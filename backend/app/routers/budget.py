import re
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query, Header, UploadFile, File
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, text
from sqlalchemy.orm import selectinload
from sqlalchemy.exc import IntegrityError
from datetime import datetime

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.models.user import User, Role
from app.models.entry import Entry, EntryStatus, PaymentMode
from app.models.budget_line import BudgetLine
from app.models.project import Project
from app.models.audit_log import AuditLog
from app.dependencies.access import assert_project_access
from app.services.realtime_bus import RealtimeBus
from app.services.entry_math import entry_spend_amount_expr, entry_paid_base_amount_expr
from app.constants.expense_taxonomy import HEADS, SUBHEADS, GROUPS, GROUP_TO_HEADS, HEAD_TO_GROUP, is_valid_head, is_valid_pair
from app.services.taxonomy_service import merged_pair_valid
from app.schemas.budget import (
    BudgetLineCreate, BudgetLineUpdate, BudgetLineOut, BudgetBulkCreate,
    BudgetSummaryOut, HeadRollup, SubHeadRollup, compute_amount,
)

router = APIRouter(tags=["budget"])

# Admin included: the frontend vendor/inventory edit sets allow admin, and
# admin has global project access — keep the backend gate aligned.
_BUDGET_ROLES = (Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)
_Z = Decimal("0.00")

# Reserved head name for the cashier's petty-cash pool. Entries logged by the
# accountant against this head are treated as advances given to the cashier.
# Cashier expenses under any other head drain this pool — see budget_summary().
PETTY_CASH_FLOAT_HEAD = "Petty Cash Float"


@router.get("/expense-taxonomy")
async def get_expense_taxonomy(_: User = Depends(require_roles(*Role))):
    """Canonical Group -> Head -> Sub-Head lists (read-only)."""
    return {
        "groups": GROUPS,
        "group_to_heads": GROUP_TO_HEADS,
        "head_to_group": HEAD_TO_GROUP,
        "heads": HEADS,
        "subheads": SUBHEADS,
    }


async def _paid_map(db: AsyncSession, project_id: str) -> dict[str, Decimal]:
    """{budget_line_id: Σ net_payable} for every non-deleted entry.

    No status gate: in this workflow every saved entry counts immediately
    against the budget — there is no Approve/Release step that admits it.

    Uses entry_spend_amount_expr() for a single-sourced spend definition —
    same number the project picker / dashboard show. Plane A only.
    """
    rows = (await db.execute(
        select(
            Entry.budget_line_id,
            func.coalesce(func.sum(entry_spend_amount_expr()), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.budget_line_id.is_not(None))
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.budget_line_id)
    )).all()
    return {r[0]: Decimal(r[1]) for r in rows}


async def _paid_base_map(db: AsyncSession, project_id: str) -> dict[str, Decimal]:
    """{budget_line_id: Σ amount_to_be_paid} (base only, excluding GST/TDS) for
    entries in a PAID PR. Feeds the New-PR "Advanced / Paid Till Date" auto-fill.
    """
    rows = (await db.execute(
        select(
            Entry.budget_line_id,
            func.coalesce(func.sum(entry_paid_base_amount_expr()), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.budget_line_id.is_not(None))
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.budget_line_id)
    )).all()
    return {r[0]: Decimal(r[1]) for r in rows}


async def _released_paid_map(db: AsyncSession, project_id: str) -> dict[str, Decimal]:
    """{budget_line_id: Σ net_payable} for non-deleted entries whose
    payment has been RELEASED (`released_at IS NOT NULL`).

    Distinct from `_paid_map`, which counts every saved entry. The Pending
    PR aggregation needs the released-only figure to separate "cash out
    the door" from "committed but not yet paid". Plane A only.
    """
    rows = (await db.execute(
        select(
            Entry.budget_line_id,
            func.coalesce(func.sum(entry_spend_amount_expr()), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.budget_line_id.is_not(None))
        .where(Entry.deleted_at.is_(None))
        .where(Entry.released_at.is_not(None))
        .group_by(Entry.budget_line_id)
    )).all()
    return {r[0]: Decimal(r[1]) for r in rows}


async def _pcf_cashier_drain(db: AsyncSession, project_id: str) -> Decimal:
    """Sum of cashier-created expenses NOT under the Petty Cash Float head.

    Pool model: the cashier's spend on Art / Costume / etc. drains the
    advance pool the accountant gave them. Adding it to the dept head and
    subtracting it from PCF leaves total project spend at the original
    advance amount.
    """
    result = await db.execute(
        select(func.coalesce(func.sum(Entry.amount_to_be_paid), 0))
        .join(User, Entry.created_by_id == User.id)
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .where(User.role == Role.ACCOUNTANT)
        .where(
            (Entry.head_of_expense != PETTY_CASH_FLOAT_HEAD)
            | (Entry.head_of_expense.is_(None))
        )
    )
    return Decimal(result.scalar() or 0)


async def _float_spend_map(db: AsyncSession, project_id: str) -> dict[str, Decimal]:
    """{budget_line_id: Σ net_payable} for Cash Ledger spends — informational only.

    Cash Ledger spends are non-PR CASH-mode entries the Accountant types to
    record how they used their float. They do NOT reduce the movie budget
    (Plane A), but the Budget Breakdown view surfaces them in a separate
    column so HO can see where the float went, dept-wise.
    """
    spend_expr = Entry.amount_to_be_paid + Entry.gst_amount - Entry.tds_amount
    rows = (await db.execute(
        select(
            Entry.budget_line_id,
            func.coalesce(func.sum(spend_expr), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.budget_line_id.is_not(None))
        .where(Entry.deleted_at.is_(None))
        .where(Entry.payment_req_id.is_(None))
        .where(Entry.is_advance_breakdown.is_(False))
        .where(Entry.payment_mode == PaymentMode.CASH)
        .group_by(Entry.budget_line_id)
    )).all()
    return {r[0]: Decimal(r[1]) for r in rows}


async def _count_map(db: AsyncSession, project_id: str) -> dict[str, int]:
    rows = (await db.execute(
        select(Entry.budget_line_id, func.count(Entry.id))
        .where(Entry.project_id == project_id)
        .where(Entry.budget_line_id.is_not(None))
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.budget_line_id)
    )).all()
    return {r[0]: int(r[1]) for r in rows}


def _to_out(line: BudgetLine, paid: Decimal, count: int, float_spend: Decimal = _Z,
            paid_base: Decimal = _Z) -> BudgetLineOut:
    # `documents` is only eager-loaded by list_budget_lines (selectinload). On
    # the create/update paths the relationship is unloaded — default it to []
    # in the instance dict so model_validate doesn't trigger an async lazy-load.
    if "documents" not in line.__dict__:
        line.__dict__["documents"] = []
    o = BudgetLineOut.model_validate(line)
    o.paid_amount = paid
    o.paid_base_amount = paid_base
    o.float_spend_amount = float_spend
    o.balance = (line.budgeted_amount or _Z) - paid
    o.entry_count = count
    return o


@router.get("/projects/{project_id}/budget-lines", response_model=list[BudgetLineOut])
async def list_budget_lines(
    project_id: str,
    head: str | None = Query(None),
    sub_head: str | None = Query(None),
    location: str | None = Query(None, description="Filter by location; use '__none__' for lines with no location"),
    kind: str | None = Query(None, description="Registry filter: 'vendor' | 'inventory' (omit for all)"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    await assert_project_access(db, current_user, project_id)
    q = (
        select(BudgetLine)
        .options(selectinload(BudgetLine.documents))
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
    )
    if kind:
        q = q.where(BudgetLine.kind == kind)
    if head:
        q = q.where(BudgetLine.head_of_expense == head)
    if sub_head:
        q = q.where(BudgetLine.sub_head_of_expense == sub_head)
    if location is not None:
        if location == "__none__":
            q = q.where(BudgetLine.location.is_(None))
        else:
            q = q.where(BudgetLine.location == location)
    q = q.order_by(BudgetLine.head_of_expense, BudgetLine.sub_head_of_expense, BudgetLine.particular_name)
    lines = (await db.execute(q)).scalars().all()
    paid = await _paid_map(db, project_id)
    paid_base = await _paid_base_map(db, project_id)
    counts = await _count_map(db, project_id)
    float_spends = await _float_spend_map(db, project_id)
    return [
        _to_out(l, paid.get(l.id, _Z), counts.get(l.id, 0), float_spends.get(l.id, _Z),
                paid_base=paid_base.get(l.id, _Z))
        for l in lines
    ]


@router.get("/projects/{project_id}/budget-lines.xlsx")
async def export_budget_lines_xlsx(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    """Download the Total Movie Budget as an .xlsx file. Includes every
    built-in column plus any user-added columns whose target is
    `budget_lines`."""
    await assert_project_access(db, current_user, project_id)
    project = (await db.execute(
        select(Project).where(Project.id == project_id)
    )).scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    lines = (await db.execute(
        select(BudgetLine)
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
        .order_by(BudgetLine.head_of_expense, BudgetLine.sub_head_of_expense, BudgetLine.particular_name)
    )).scalars().all()
    paid = await _paid_map(db, project_id)

    from app.services.excel_service import build_total_movie_budget_xlsx
    xlsx_bytes = build_total_movie_budget_xlsx(project, lines, paid)

    safe_code = (project.code or "budget").replace("/", "_").replace("\\", "_")
    filename = f"{safe_code}_total_movie_budget.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/projects/{project_id}/budget-summary", response_model=BudgetSummaryOut)
async def budget_summary(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    await assert_project_access(db, current_user, project_id)
    lines = (await db.execute(
        select(BudgetLine)
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
    )).scalars().all()
    paid = await _paid_map(db, project_id)
    pcf_drain = await _pcf_cashier_drain(db, project_id)

    heads: dict[str, dict] = {}
    for l in lines:
        h = heads.setdefault(l.head_of_expense, {})
        s = h.setdefault(l.sub_head_of_expense, {"budgeted": _Z, "paid": _Z, "count": 0})
        s["budgeted"] += l.budgeted_amount or _Z
        s["paid"] += paid.get(l.id, _Z)
        s["count"] += 1

    out_heads: list[HeadRollup] = []
    tb = tp = _Z
    for head_name, subs in heads.items():
        sub_rollups = []
        hb = hp = _Z
        for sub_name, agg in subs.items():
            bal = agg["budgeted"] - agg["paid"]
            sub_rollups.append(SubHeadRollup(
                sub_head_of_expense=sub_name, budgeted=agg["budgeted"],
                paid=agg["paid"], balance=bal, line_count=agg["count"],
            ))
            hb += agg["budgeted"]
            hp += agg["paid"]
        # Pool model: PCF head's "paid" is REMAINING float, not total advanced.
        # Subtracting cashier spend keeps total project spend = advance amount.
        if head_name == PETTY_CASH_FLOAT_HEAD:
            hp -= pcf_drain
        out_heads.append(HeadRollup(
            head_of_expense=head_name, budgeted=hb, paid=hp, balance=hb - hp,
            sub_heads=sub_rollups,
        ))
        tb += hb
        tp += hp
    return BudgetSummaryOut(
        heads=out_heads, total_budgeted=tb, total_paid=tp, total_balance=tb - tp,
    )


def _code_prefix(project_code: str | None) -> str:
    """Numeric prefix for a project's vendor/inventory codes (SVC-61 → '61')."""
    nums = re.findall(r"\d+", project_code or "")
    return nums[-1] if nums else ""


async def _next_code_seq(db: AsyncSession, project_id: str, prefix: str) -> int:
    """Next per-project code sequence (max existing suffix + 1). Callers MUST
    hold the per-project advisory lock so concurrent creates don't collide."""
    codes = (await db.execute(
        select(BudgetLine.code)
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
        .where(BudgetLine.code.is_not(None))
    )).scalars().all()
    max_seq = 0
    for c in codes:
        suffix = c[len(prefix):] if prefix and c.startswith(prefix) else c
        try:
            max_seq = max(max_seq, int(suffix))
        except (ValueError, TypeError):
            pass
    return max_seq + 1


async def _lock_project_codes(db: AsyncSession, project_id: str) -> None:
    """Serialize code allocation per project for the rest of this transaction,
    so the concurrent creates a 'Save all' fires can't claim the same code."""
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:k))"), {"k": project_id})


async def _create_one(db: AsyncSession, project_id: str, user: User, body: BudgetLineCreate,
                      code: str | None = None) -> BudgetLine:
    # Project-scoped validation: accept the (head, sub_head) pair when either the
    # static taxonomy admits it OR the project's custom_taxonomy admits it.
    project_row = (await db.execute(
        select(Project.custom_taxonomy).where(Project.id == project_id)
    )).first()
    project_custom = project_row[0] if project_row else None
    if not merged_pair_valid(project_custom, body.head_of_expense, body.sub_head_of_expense):
        raise HTTPException(
            status_code=400,
            detail="Invalid head/sub-head pair — add it to this project's custom taxonomy first",
        )
    data = body.model_dump()
    # Auto-fill budgeted_amount from units × qty × rate when caller didn't
    # set it explicitly. Caller-supplied non-zero amount always wins
    # (override for flat/package lines).
    if not data.get("budgeted_amount"):
        derived = compute_amount(
            data.get("no_of_units"),
            data.get("qty_per_units"),
            data.get("rate"),
        )
        if derived is not None:
            data["budgeted_amount"] = derived
    line = BudgetLine(project_id=project_id, created_by_id=user.id, code=code, **data)
    db.add(line)
    return line


@router.post("/projects/{project_id}/budget-lines", response_model=BudgetLineOut, status_code=201)
async def create_budget_line(
    project_id: str,
    body: BudgetLineCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BUDGET_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    await assert_project_access(db, current_user, project_id)
    await _lock_project_codes(db, project_id)
    project_code = (await db.execute(select(Project.code).where(Project.id == project_id))).scalar()
    prefix = _code_prefix(project_code)
    seq = await _next_code_seq(db, project_id, prefix)
    line = await _create_one(db, project_id, current_user, body, code=f"{prefix}{seq:03d}")
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="This particular already exists under that head/sub-head")
    db.add(AuditLog(entry_id=None, user_id=current_user.id,
                    action=f"Budget line created: {line.head_of_expense} / {line.sub_head_of_expense} / {line.particular_name}"))
    await db.commit()
    await db.refresh(line)
    out = _to_out(line, _Z, 0)
    await RealtimeBus.publish(
        f"project:{project_id}:budget-lines",
        {"type": "created", "client_id": x_client_id, "row": out.model_dump(mode="json")},
    )
    return out


@router.post("/projects/{project_id}/budget-lines/bulk", response_model=list[BudgetLineOut], status_code=201)
async def bulk_create_budget_lines(
    project_id: str,
    body: BudgetBulkCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BUDGET_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    await assert_project_access(db, current_user, project_id)
    await _lock_project_codes(db, project_id)
    project_code = (await db.execute(select(Project.code).where(Project.id == project_id))).scalar()
    prefix = _code_prefix(project_code)
    base = await _next_code_seq(db, project_id, prefix)
    created: list[BudgetLine] = []
    for i, item in enumerate(body.lines):
        created.append(await _create_one(db, project_id, current_user, item, code=f"{prefix}{base + i:03d}"))
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Duplicate particular under a head/sub-head in this batch")
    db.add(AuditLog(entry_id=None, user_id=current_user.id,
                    action=f"Budget draft saved: {len(created)} line(s)"))
    await db.commit()
    for l in created:
        await db.refresh(l)
    outs = [_to_out(l, _Z, 0) for l in created]
    topic = f"project:{project_id}:budget-lines"
    for out in outs:
        await RealtimeBus.publish(
            topic, {"type": "created", "client_id": x_client_id, "row": out.model_dump(mode="json")},
        )
    return outs


async def _load_line(db: AsyncSession, line_id: str, current_user: User) -> BudgetLine:
    line = (await db.execute(
        select(BudgetLine).where(BudgetLine.id == line_id).where(BudgetLine.deleted_at.is_(None))
    )).scalar_one_or_none()
    if not line:
        raise HTTPException(status_code=404, detail="Budget line not found")
    await assert_project_access(db, current_user, line.project_id)
    return line


@router.patch("/budget-lines/{line_id}", response_model=BudgetLineOut)
async def update_budget_line(
    line_id: str,
    body: BudgetLineUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BUDGET_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    line = await _load_line(db, line_id, current_user)
    patch = body.model_dump(exclude_none=True)
    # Head/Sub-Head are editable on saved lines. When both are supplied (the
    # frontend only sends them together), validate the pair just like create.
    if "head_of_expense" in patch and "sub_head_of_expense" in patch:
        project_custom = (await db.execute(
            select(Project.custom_taxonomy).where(Project.id == line.project_id)
        )).scalar_one_or_none()
        if not merged_pair_valid(project_custom, patch["head_of_expense"], patch["sub_head_of_expense"]):
            raise HTTPException(
                status_code=400,
                detail="Invalid head/sub-head pair — add it to this project's custom taxonomy first",
            )
    # If caller is updating any decomposition field but NOT explicitly
    # setting budgeted_amount, re-derive Amount from the resulting
    # (no_of_units × qty × rate). Explicit budgeted_amount still wins.
    touches_decomp = any(k in patch for k in ("no_of_units", "qty_per_units", "rate"))
    explicit_amount = "budgeted_amount" in patch
    for field, value in patch.items():
        setattr(line, field, value)
    if touches_decomp and not explicit_amount:
        derived = compute_amount(line.no_of_units, line.qty_per_units, line.rate)
        if derived is not None:
            line.budgeted_amount = derived
    db.add(AuditLog(entry_id=None, user_id=current_user.id,
                    action=f"Budget line updated: {line.particular_name}"))
    await db.commit()
    await db.refresh(line)
    paid = (await _paid_map(db, line.project_id)).get(line.id, _Z)
    paid_base = (await _paid_base_map(db, line.project_id)).get(line.id, _Z)
    counts = (await _count_map(db, line.project_id)).get(line.id, 0)
    out = _to_out(line, paid, counts, paid_base=paid_base)
    await RealtimeBus.publish(
        f"project:{line.project_id}:budget-lines",
        {"type": "updated", "client_id": x_client_id, "row": out.model_dump(mode="json")},
    )
    return out


@router.delete("/budget-lines/{line_id}")
async def delete_budget_line(
    line_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BUDGET_ROLES)),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    line = await _load_line(db, line_id, current_user)
    linked = (await db.execute(
        select(func.count(Entry.id))
        .where(Entry.budget_line_id == line.id)
        .where(Entry.deleted_at.is_(None))
    )).scalar_one() or 0
    if linked > 0:
        raise HTTPException(
            status_code=400,
            detail=(
                f"This budget line has {linked} linked "
                f"{'entry' if linked == 1 else 'entries'} — remove or unlink them first."
            ),
        )
    line.deleted_at = datetime.utcnow()
    db.add(AuditLog(entry_id=None, user_id=current_user.id,
                    action=f"Budget line deleted: {line.head_of_expense} / {line.sub_head_of_expense} / {line.particular_name}"))
    await db.commit()
    await RealtimeBus.publish(
        f"project:{line.project_id}:budget-lines",
        {"type": "deleted", "client_id": x_client_id, "id": line.id},
    )
    return {"message": "Budget line deleted"}


# ── Total Movie Budget: Excel import (preview / commit) ──────────────────

@router.post("/projects/{project_id}/budget-lines/import")
async def import_budget_lines_xlsx(
    project_id: str,
    file: UploadFile = File(...),
    preview: bool = Query(False),
    commit: bool = Query(False),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_BUDGET_ROLES)),
):
    """Parse an .xlsx and either return a diff preview or apply it.

    Match strategy: (head, sub_head, particular_name). Updates touch the
    editable fields; inserts go through the existing _create_one path so
    the (head, sub_head) taxonomy check + duplicate guard run unchanged.
    """
    if preview == commit:
        raise HTTPException(status_code=400, detail="Pass either ?preview=true or ?commit=true (not both).")
    await assert_project_access(db, current_user, project_id)

    existing = (await db.execute(
        select(BudgetLine)
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
    )).scalars().all()

    file_bytes = await file.read()
    from app.services.excel_service import parse_budget_lines_xlsx
    diff = parse_budget_lines_xlsx(file_bytes, existing)

    if preview:
        return diff

    # commit: apply updates + inserts in a single transaction.
    by_id = {l.id: l for l in existing}
    updated_n = 0
    inserted_n = 0
    for u in diff.get("updated", []):
        line = by_id.get(u.get("id"))
        if not line:
            continue
        touched_decomp = False
        explicit_amount = False
        for field in ("vendor_name", "description", "pan_number", "gst_number",
                      "bank_account_name", "bank_account_number", "ifsc_code",
                      "unit", "no_of_units", "qty_per_units", "rate",
                      "budgeted_amount", "extra"):
            if field in u and u[field] is not None:
                setattr(line, field, u[field])
                if field in ("no_of_units", "qty_per_units", "rate"):
                    touched_decomp = True
                if field == "budgeted_amount":
                    explicit_amount = True
        if touched_decomp and not explicit_amount:
            derived = compute_amount(line.no_of_units, line.qty_per_units, line.rate)
            if derived is not None:
                line.budgeted_amount = derived
        updated_n += 1

    for ins in diff.get("inserted", []):
        try:
            body = BudgetLineCreate(
                head_of_expense=ins.get("head_of_expense"),
                sub_head_of_expense=ins.get("sub_head_of_expense"),
                particular_name=ins.get("particular_name"),
                unit=ins.get("unit"),
                no_of_units=ins.get("no_of_units"),
                qty_per_units=ins.get("qty_per_units"),
                rate=ins.get("rate"),
                budgeted_amount=ins.get("budgeted_amount") or 0,
                vendor_name=ins.get("vendor_name") or "",
                description=ins.get("description") or "",
                pan_number=ins.get("pan_number") or "",
                gst_number=ins.get("gst_number") or "",
                bank_account_name=ins.get("bank_account_name") or "",
                bank_account_number=ins.get("bank_account_number") or "",
                ifsc_code=ins.get("ifsc_code") or "",
                extra=ins.get("extra") or {},
            )
        except Exception:
            continue
        await _create_one(db, project_id, current_user, body)
        inserted_n += 1

    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Duplicate (head, sub-head, particular) in the imported file.",
        )
    db.add(AuditLog(
        entry_id=None, user_id=current_user.id,
        action=(
            f"Total Movie Budget imported from Excel: "
            f"{inserted_n} added, {updated_n} modified, "
            f"{len(diff.get('skipped', []))} skipped"
        ),
    ))
    await db.commit()
    return {"ok": True, "added": inserted_n, "modified": updated_n,
            "skipped": len(diff.get("skipped", []))}
