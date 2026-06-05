"""Server-Sent Events endpoints for live project collaboration.

Two streams per project:
  GET /projects/{pid}/budget-lines/stream  → budget-line CRUD events
  GET /projects/{pid}/entries/stream       → entry CRUD events

Auth is via `?token=...` query param (EventSource cannot send custom
headers cross-browser) OR the standard Authorization header.

Event format (SSE spec):
    event: created
    data: {"client_id": "...", "row": {...}}

Topic naming convention:
    project:{pid}:budget-lines
    project:{pid}:entries
"""
import asyncio
import json
import logging
from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user_via_query_or_header
from app.dependencies.access import assert_project_access
from app.models.user import User
from app.services.realtime_bus import RealtimeBus

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/projects", tags=["realtime"])

HEARTBEAT_SECONDS = 25.0


async def _event_stream(topic: str, request: Request):
    """Pull events off the per-subscriber queue and format them as SSE.

    A `:ping` heartbeat keeps the connection alive through proxies that
    close idle TCP after 30–60 s.
    """
    q = RealtimeBus.subscribe(topic)
    try:
        # Hello frame so the client can confirm the stream is established.
        yield "event: open\ndata: {}\n\n"
        while True:
            if await request.is_disconnected():
                break
            try:
                ev = await asyncio.wait_for(q.get(), timeout=HEARTBEAT_SECONDS)
            except asyncio.TimeoutError:
                yield ": ping\n\n"
                continue
            ev_type = ev.get("type", "message")
            payload = json.dumps(ev, default=str)
            yield f"event: {ev_type}\ndata: {payload}\n\n"
    finally:
        RealtimeBus.unsubscribe(topic, q)


@router.get("/{project_id}/budget-lines/stream")
async def stream_budget_lines(
    project_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user_via_query_or_header),
):
    await assert_project_access(db, current_user, project_id)
    topic = f"project:{project_id}:budget-lines"
    return StreamingResponse(
        _event_stream(topic, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",   # nginx: don't buffer
            "Connection": "keep-alive",
        },
    )


@router.get("/{project_id}/entries/stream")
async def stream_entries(
    project_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user_via_query_or_header),
):
    await assert_project_access(db, current_user, project_id)
    topic = f"project:{project_id}:entries"
    return StreamingResponse(
        _event_stream(topic, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/{project_id}/requisitions/stream")
async def stream_requisitions(
    project_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user_via_query_or_header),
):
    """SSE channel for the v4 Payment Requisition chain. Every state change
    on a PR in this project (raise / approve / return / mark-paid) broadcasts
    here so role-specific inboxes refresh live."""
    await assert_project_access(db, current_user, project_id)
    topic = f"project:{project_id}:requisitions"
    return StreamingResponse(
        _event_stream(topic, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/{project_id}/funds/stream")
async def stream_funds(
    project_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user_via_query_or_header),
):
    """SSE channel for Plane B cash movements (fund_releases + fund_requests).

    Distinct from the entries channel: budget aggregations live on `entries`,
    cash ledger lives on `funds`. Cashier sees only their own project access;
    accountant/admin/producer/EP see everything in the project."""
    await assert_project_access(db, current_user, project_id)
    topic = f"project:{project_id}:funds"
    return StreamingResponse(
        _event_stream(topic, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/{project_id}/estimated-budget/stream")
async def stream_estimated_budget(
    project_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user_via_query_or_header),
):
    """SSE channel for per-schedule Estimated Budget GIVEN/REMAINING updates.

    Published whenever a Daily Budget Sheet save / submit / row-delete shifts
    the cached `estimated_budget_rows.given_total` for any row. Payload
    includes `schedule_id` so consumers filter to the open schedule.
    """
    await assert_project_access(db, current_user, project_id)
    topic = f"project:{project_id}:estimated-budget"
    return StreamingResponse(
        _event_stream(topic, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
