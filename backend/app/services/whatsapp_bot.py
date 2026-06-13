"""
Inbound WhatsApp message handler for the producer query bot.

Flow: receive sender phone + text → look up User → verify role →
      parse intent (GPT-4o) → query DB → send reply.

Called as a BackgroundTask from the webhook router; creates its own
AsyncSession so the request session lifecycle doesn't matter.
"""
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User, Role
from app.models.payment_requisition import PaymentRequisition, PRStatus
from app.models.project import Project
from app.models.pr_approval_step import PRApprovalStep, PRStepStatus
from app.models.entry import Entry
from app.services.whatsapp_service import send_text_message, _normalize_phone
from app.services.whatsapp_nlp import parse_producer_query


async def handle_inbound_message(sender_phone: str, message_text: str) -> None:
    """Entry point called as a FastAPI BackgroundTask.
    Creates its own DB session — never raises (errors are printed).
    """
    from app.database import AsyncSessionLocal
    async with AsyncSessionLocal() as db:
        try:
            await _dispatch(db, sender_phone, message_text)
        except Exception as e:
            print(f"[WhatsApp bot] unhandled error for {sender_phone}: {e}")


# ── Internal dispatcher ──────────────────────────────────────────────────────


async def _dispatch(db: AsyncSession, sender_phone: str, message_text: str) -> None:
    user = await _find_user(db, sender_phone)
    if not user:
        await send_text_message(sender_phone, "Access denied: your number is not registered in Cine Ledger.")
        return
    if user.role not in (Role.PRODUCER, Role.ADMIN):
        await send_text_message(sender_phone, "Access denied: only Producers can use this service.")
        return

    intent = await parse_producer_query(message_text)
    intent_type = intent.get("intent", "unknown")
    project_name = intent.get("project_name")
    date_str = intent.get("date")
    pr_number = intent.get("pr_number")

    if intent_type == "project_updates":
        reply = await _project_updates(db, project_name)
    elif intent_type == "payments_on_date":
        reply = await _payments_on_date(db, date_str)
    elif intent_type == "pr_status":
        reply = await _pr_status(db, pr_number, project_name)
    elif intent_type == "pending_prs":
        reply = await _pending_prs(db, project_name)
    else:
        reply = (
            "Sorry, I didn't understand that. Try:\n"
            "- 'updates on project Alpha'\n"
            "- 'payments on 25 Feb'\n"
            "- 'PR status 45'\n"
            "- 'pending PRs for Alpha'"
        )

    await send_text_message(sender_phone, reply)


async def _find_user(db: AsyncSession, phone: str) -> User | None:
    normalized = _normalize_phone(phone)
    if not normalized:
        return None
    result = await db.execute(
        select(User)
        .where(User.whatsapp_number == normalized)
        .where(User.is_active.is_(True))
        .where(User.deleted_at.is_(None))
    )
    return result.scalar_one_or_none()


# ── Intent handlers ──────────────────────────────────────────────────────────


async def _project_updates(db: AsyncSession, project_name: str | None) -> str:
    if not project_name:
        return "Please specify a project name. Example: 'updates on project Alpha'"

    cutoff = datetime.utcnow() - timedelta(days=7)
    rows = (await db.execute(
        select(
            PaymentRequisition,
            Project.name.label("proj_name"),
            func.coalesce(_entry_total_subq(), PaymentRequisition.advance_amount, 0).label("total"),
        )
        .join(Project, Project.id == PaymentRequisition.project_id)
        .where(Project.name.ilike(f"%{project_name}%"))
        .where(PaymentRequisition.raised_at >= cutoff)
        .where(PaymentRequisition.deleted_at.is_(None))
        .order_by(PaymentRequisition.raised_at.desc())
        .limit(10)
    )).all()

    if not rows:
        return f"No PRs found for '{project_name}' in the last 7 days."

    proj = rows[0].proj_name
    count = len(rows)
    lines = [f"*{proj}* — last 7 days ({count} PR{'s' if count > 1 else ''}):"]
    for row in rows:
        pr = row.PaymentRequisition
        total = Decimal(str(row.total or 0))
        lines.append(f"PR-{pr.pr_no} {pr.status.value.upper()} Rs.{total:,.0f}")
    return "\n".join(lines)


async def _payments_on_date(db: AsyncSession, date_str: str | None) -> str:
    if not date_str:
        return "Please specify a date. Example: 'payments on 25 Feb'"
    try:
        paid_date = date.fromisoformat(date_str)
    except (ValueError, TypeError):
        return f"Could not parse date '{date_str}'. Try: 'payments on 25 Feb 2026'"

    rows = (await db.execute(
        select(
            PaymentRequisition,
            Project.name.label("proj_name"),
            func.coalesce(_entry_total_subq(), PaymentRequisition.advance_amount, 0).label("total"),
        )
        .join(Project, Project.id == PaymentRequisition.project_id)
        .where(PaymentRequisition.status == PRStatus.PAID)
        .where(func.date(PaymentRequisition.paid_at) == paid_date)
        .where(PaymentRequisition.deleted_at.is_(None))
        .order_by(PaymentRequisition.paid_at.desc())
    )).all()

    if not rows:
        return f"No payments found on {paid_date.strftime('%d %b %Y')}."

    display_date = paid_date.strftime("%d %b %Y")
    grand_total = sum(Decimal(str(r.total or 0)) for r in rows)
    count = len(rows)
    lines = [f"*Payments on {display_date}* ({count} PR{'s' if count > 1 else ''}):"]
    for row in rows:
        pr = row.PaymentRequisition
        total = Decimal(str(row.total or 0))
        lines.append(f"PR-{pr.pr_no} ({row.proj_name}) Rs.{total:,.0f}")
    lines.append(f"*Total: Rs.{grand_total:,.0f}*")
    return "\n".join(lines)


async def _pr_status(db: AsyncSession, pr_number: int | None, project_name: str | None) -> str:
    if not pr_number:
        return "Please specify a PR number. Example: 'PR status 45'"

    stmt = (
        select(
            PaymentRequisition,
            Project.name.label("proj_name"),
            func.coalesce(_entry_total_subq(), PaymentRequisition.advance_amount, 0).label("total"),
        )
        .join(Project, Project.id == PaymentRequisition.project_id)
        .where(PaymentRequisition.pr_no == pr_number)
        .where(PaymentRequisition.deleted_at.is_(None))
        .order_by(PaymentRequisition.created_at.desc())
    )
    if project_name:
        stmt = stmt.where(Project.name.ilike(f"%{project_name}%"))

    row = (await db.execute(stmt.limit(1))).one_or_none()
    if not row:
        return f"PR-{pr_number} not found."

    pr = row.PaymentRequisition
    total = Decimal(str(row.total or 0))
    status_label = pr.status.value.replace("_", " ").title()
    msg = f"*PR-{pr.pr_no}* ({row.proj_name})\nStatus: {status_label}\nAmount: Rs.{total:,.0f}"
    if pr.paid_at:
        msg += f"\nPaid on: {pr.paid_at.strftime('%d %b %Y')}"
    return msg


async def _pending_prs(db: AsyncSession, project_name: str | None) -> str:
    if not project_name:
        return "Please specify a project name. Example: 'pending PRs for Alpha'"

    awaiting_subq = (
        select(PRApprovalStep.role)
        .where(PRApprovalStep.pr_id == PaymentRequisition.id)
        .where(PRApprovalStep.status == PRStepStatus.PENDING)
        .order_by(PRApprovalStep.step_order)
        .limit(1)
        .scalar_subquery()
    )

    rows = (await db.execute(
        select(
            PaymentRequisition,
            Project.name.label("proj_name"),
            func.coalesce(_entry_total_subq(), PaymentRequisition.advance_amount, 0).label("total"),
            awaiting_subq.label("awaiting_role"),
        )
        .join(Project, Project.id == PaymentRequisition.project_id)
        .where(Project.name.ilike(f"%{project_name}%"))
        .where(PaymentRequisition.status == PRStatus.IN_APPROVAL)
        .where(PaymentRequisition.deleted_at.is_(None))
        .order_by(PaymentRequisition.pr_no.desc())
    )).all()

    if not rows:
        return f"No pending PRs found for '{project_name}'."

    proj = rows[0].proj_name
    count = len(rows)
    lines = [f"*Pending PRs — {proj}* ({count}):"]
    for row in rows:
        pr = row.PaymentRequisition
        total = Decimal(str(row.total or 0))
        awaiting = str(row.awaiting_role or "").replace("_", " ").title()
        lines.append(f"PR-{pr.pr_no} Rs.{total:,.0f} -> awaiting: {awaiting}")
    return "\n".join(lines)


def _entry_total_subq():
    """Correlated scalar subquery: sum net_payable (amount+gst-tds) from entries for outer PR."""
    return (
        select(func.sum(Entry.amount_to_be_paid + Entry.gst_amount - Entry.tds_amount))
        .where(Entry.payment_req_id == PaymentRequisition.id)
        .where(Entry.deleted_at.is_(None))
        .scalar_subquery()
    )
