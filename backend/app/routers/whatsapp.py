"""
WhatsApp webhook router.

GET  /whatsapp/webhook  — Meta's one-time verification handshake
POST /whatsapp/webhook  — Inbound message delivery from Meta

Meta requires:
  1. GET endpoint returns hub.challenge when hub.verify_token matches.
  2. POST endpoint returns 200 within a few seconds; real work is backgrounded.
  3. POST payload is HMAC-SHA256 signed with the App Secret — verified here.
"""
from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse

from app.config import settings
from app.services.whatsapp_service import verify_webhook_signature
from app.services.whatsapp_bot import handle_inbound_message

router = APIRouter(prefix="/whatsapp", tags=["whatsapp"])


@router.get("/webhook")
async def verify_webhook(
    hub_mode: str = Query(alias="hub.mode", default=""),
    hub_challenge: str = Query(alias="hub.challenge", default=""),
    hub_verify_token: str = Query(alias="hub.verify_token", default=""),
) -> PlainTextResponse:
    """Meta calls this GET once when you register the webhook URL.
    Must echo back hub.challenge if the verify token matches."""
    if hub_mode == "subscribe" and hub_verify_token == settings.WHATSAPP_VERIFY_TOKEN:
        return PlainTextResponse(hub_challenge)
    raise HTTPException(status_code=403, detail="Webhook verification failed")


@router.post("/webhook")
async def receive_message(
    request: Request,
    background_tasks: BackgroundTasks,
) -> dict:
    """Meta delivers all inbound messages here.
    Signature is verified then the message is dispatched as a background task.
    Always returns 200 so Meta doesn't retry."""
    body_bytes = await request.body()
    signature = request.headers.get("X-Hub-Signature-256")

    if settings.WHATSAPP_APP_SECRET and not verify_webhook_signature(body_bytes, signature):
        raise HTTPException(status_code=403, detail="Invalid webhook signature")

    try:
        payload = await request.json()
        entry = payload.get("entry", [{}])[0]
        change = entry.get("changes", [{}])[0].get("value", {})
        messages = change.get("messages", [])
        if not messages:
            return {"status": "ok"}  # status update, delivery receipt, etc.

        msg = messages[0]
        if msg.get("type") != "text":
            return {"status": "ok"}  # ignore image/audio/etc.

        sender_phone: str = msg.get("from", "")
        text: str = msg.get("text", {}).get("body", "").strip()

        if sender_phone and text:
            background_tasks.add_task(handle_inbound_message, sender_phone, text)
    except Exception as e:
        print(f"[WhatsApp webhook] payload parse error: {e}")

    return {"status": "ok"}
