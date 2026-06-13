import re
import hmac
import hashlib
import httpx
from app.config import settings


def _normalize_phone(raw: str) -> str | None:
    """Strip non-digits and return E.164 digits (no +) for Indian numbers.

    Handles: 10-digit (9876543210), 0-prefix (09876543210),
             91-prefix (919876543210), +91 with spaces.
    Returns None if the result is unparseable (< 10 meaningful digits).
    """
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 10:
        return "91" + digits
    if len(digits) == 11 and digits.startswith("0"):
        return "91" + digits[1:]
    if len(digits) == 12 and digits.startswith("91"):
        return digits
    if len(digits) > 12:
        return digits  # international; use as-is
    return None


async def send_text_message(to: str, body: str) -> bool:
    """Send a WhatsApp text message via Meta Cloud API.

    Returns True on success, False on any error — never raises.
    The `to` parameter must already be in normalized E.164 digit form.
    """
    if not settings.WHATSAPP_ACCESS_TOKEN or not settings.WHATSAPP_PHONE_NUMBER_ID:
        print("[WhatsApp] send skipped — WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID not set")
        return False

    url = (
        f"https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}"
        f"/{settings.WHATSAPP_PHONE_NUMBER_ID}/messages"
    )
    payload = {
        "messaging_product": "whatsapp",
        "to": to,
        "type": "text",
        "text": {"body": body},
    }
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                url,
                json=payload,
                headers={"Authorization": f"Bearer {settings.WHATSAPP_ACCESS_TOKEN}"},
            )
            if resp.status_code >= 400:
                print(f"[WhatsApp] send failed ({resp.status_code}): {resp.text[:300]}")
                return False
            return True
    except Exception as e:
        print(f"[WhatsApp] send error to {to}: {e}")
        return False


def verify_webhook_signature(body_bytes: bytes, signature_header: str | None) -> bool:
    """Verify X-Hub-Signature-256 from Meta webhook delivery.

    Returns False (not raises) if secret is unconfigured or signature mismatches.
    """
    if not settings.WHATSAPP_APP_SECRET or not signature_header:
        return False
    mac = hmac.new(
        settings.WHATSAPP_APP_SECRET.encode(),
        body_bytes,
        hashlib.sha256,
    )
    expected = "sha256=" + mac.hexdigest()
    return hmac.compare_digest(expected, signature_header)
