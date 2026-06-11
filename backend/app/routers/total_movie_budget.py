"""Total Movie Budget — a simple, isolated budgeting sheet.

Columns: head · sub head · description · vendor/party · budgeted · paid · balance.
Deliberately decoupled from `budget_lines` (vendor/inventory) and from the PR
pipeline. `paid` is derived from PAID-PR entry spend matched by (head, sub,
vendor); `balance = budgeted − paid`. The sum of `budgeted` feeds the Budget
Breakdown "Total Movie Budget" card.
"""
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Header
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies.db import get_db
from app.dependencies.auth import require_roles
from app.dependencies.access import assert_project_access
from app.models.user import User, Role
from app.models.entry import Entry
from app.models.project import Project
from app.models.audit_log import AuditLog
from app.models.total_movie_budget_line import TotalMovieBudgetLine
from app.services.entry_math import entry_spend_amount_expr
from app.services.taxonomy_service import merged_pair_valid
from app.schemas.total_movie_budget import (
    TotalMovieBudgetLineCreate, TotalMovieBudgetLineUpdate, TotalMovieBudgetLineOut,
    TotalMovieBudgetBulkCreate, TotalMovieBudgetSummaryOut, TMBHeadRollup, TMBSubHeadRollup,
)

router = APIRouter(tags=["total_movie_budget"])

_TMB_EDIT_ROLES = (Role.ACCOUNTANT, Role.ACCOUNTS_TEAM, Role.ADMIN)
_Z = Decimal("0.00")


# ── paid attribution ───────────────────────────────────────────────────────
async def _paid_maps(
    db: AsyncSession, project_id: str,
) -> tuple[dict[tuple[str, str, str], Decimal], dict[tuple[str, str], Decimal]]:
    """Two PAID-PR spend maps for this project:
      - by (head, sub, vendor) — used to attribute paid to a specific line
      - by (head, sub)         — category total / blank-vendor fallback
    Reuses entry_spend_amount_expr (only PAID-PR, non-breakdown entries)."""
    rows = (await db.execute(
        select(
            Entry.head_of_expense,
            Entry.sub_head_of_expense,
            Entry.vendor_name,
            func.coalesce(func.sum(entry_spend_amount_expr()), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.head_of_expense, Entry.sub_head_of_expense, Entry.vendor_name)
    )).all()
    by_hsv: dict[tuple[str, str, str], Decimal] = {}
    by_hs: dict[tuple[str, str], Decimal] = {}
    for h, s, v, amt in rows:
        amt = Decimal(amt or 0)
        hh, ss, vv = (h or ""), (s or ""), (v or "")
        by_hsv[(hh, ss, vv)] = by_hsv.get((hh, ss, vv), _Z) + amt
        by_hs[(hh, ss)] = by_hs.get((hh, ss), _Z) + amt
    return by_hsv, by_hs


def _line_paid(line: TotalMovieBudgetLine, by_hsv, by_hs) -> Decimal:
    """Paid attributed to a single line: exact (head, sub, vendor) match when the
    line names a vendor/party; otherwise the whole (head, sub) category total."""
    if line.vendor_party:
        return by_hsv.get(
            (line.head_of_expense, line.sub_head_of_expense, line.vendor_party), _Z
        )
    return by_hs.get((line.head_of_expense, line.sub_head_of_expense), _Z)


def _to_out(line: TotalMovieBudgetLine, paid: Decimal) -> TotalMovieBudgetLineOut:
    o = TotalMovieBudgetLineOut.model_validate(line)
    o.paid = paid
    o.balance = (line.budgeted_amount or _Z) - paid
    return o


async def _project_custom(db: AsyncSession, project_id: str):
    row = (await db.execute(
        select(Project.custom_taxonomy).where(Project.id == project_id)
    )).first()
    return row[0] if row else None


async def _validate_pair(db: AsyncSession, project_id: str, head: str, sub: str) -> None:
    if not merged_pair_valid(await _project_custom(db, project_id), head, sub):
        raise HTTPException(
            status_code=400,
            detail="Invalid head/sub-head pair — add it to this project's custom taxonomy first",
        )


# ── list / summary ──────────────────────────────────────────────────────────
@router.get("/projects/{project_id}/total-movie-budget", response_model=list[TotalMovieBudgetLineOut])
async def list_total_movie_budget(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    await assert_project_access(db, current_user, project_id)
    lines = (await db.execute(
        select(TotalMovieBudgetLine)
        .where(TotalMovieBudgetLine.project_id == project_id)
        .where(TotalMovieBudgetLine.deleted_at.is_(None))
        .order_by(
            TotalMovieBudgetLine.head_of_expense,
            TotalMovieBudgetLine.sub_head_of_expense,
            TotalMovieBudgetLine.created_at,
        )
    )).scalars().all()
    by_hsv, by_hs = await _paid_maps(db, project_id)
    return [_to_out(l, _line_paid(l, by_hsv, by_hs)) for l in lines]


@router.get("/projects/{project_id}/total-movie-budget/summary", response_model=TotalMovieBudgetSummaryOut)
async def total_movie_budget_summary(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*Role)),
):
    await assert_project_access(db, current_user, project_id)
    lines = (await db.execute(
        select(TotalMovieBudgetLine)
        .where(TotalMovieBudgetLine.project_id == project_id)
        .where(TotalMovieBudgetLine.deleted_at.is_(None))
    )).scalars().all()
    _, by_hs = await _paid_maps(db, project_id)

    # budgeted rolls up per (head, sub); paid per (head, sub) is the category
    # total (set once — never the sum of per-line paids, which can double-count).
    heads: dict[str, dict[str, dict]] = {}
    for l in lines:
        h = heads.setdefault(l.head_of_expense, {})
        s = h.setdefault(l.sub_head_of_expense, {"budgeted": _Z, "count": 0})
        s["budgeted"] += l.budgeted_amount or _Z
        s["count"] += 1

    out_heads: list[TMBHeadRollup] = []
    total_budgeted = total_paid = _Z
    for head_name in sorted(heads):
        subs = heads[head_name]
        h_budgeted = h_paid = _Z
        sub_rollups: list[TMBSubHeadRollup] = []
        for sub_name in sorted(subs):
            data = subs[sub_name]
            budgeted = data["budgeted"]
            paid = by_hs.get((head_name, sub_name), _Z)
            sub_rollups.append(TMBSubHeadRollup(
                sub_head_of_expense=sub_name,
                budgeted=budgeted, paid=paid, balance=budgeted - paid,
                line_count=data["count"],
            ))
            h_budgeted += budgeted
            h_paid += paid
        out_heads.append(TMBHeadRollup(
            head_of_expense=head_name,
            budgeted=h_budgeted, paid=h_paid, balance=h_budgeted - h_paid,
            sub_heads=sub_rollups,
        ))
        total_budgeted += h_budgeted
        total_paid += h_paid

    return TotalMovieBudgetSummaryOut(
        heads=out_heads,
        total_budgeted=total_budgeted,
        total_paid=total_paid,
        total_balance=total_budgeted - total_paid,
    )


# ── create / bulk / update / delete ─────────────────────────────────────────
async def _create_one(
    db: AsyncSession, project_id: str, user: User, body: TotalMovieBudgetLineCreate,
) -> TotalMovieBudgetLine:
    await _validate_pair(db, project_id, body.head_of_expense, body.sub_head_of_expense)
    line = TotalMovieBudgetLine(
        project_id=project_id,
        created_by_id=user.id,
        head_of_expense=body.head_of_expense,
        sub_head_of_expense=body.sub_head_of_expense,
        description=body.description or "",
        vendor_party=body.vendor_party or "",
        budgeted_amount=body.budgeted_amount or _Z,
    )
    db.add(line)
    return line


@router.post("/projects/{project_id}/total-movie-budget", response_model=TotalMovieBudgetLineOut, status_code=201)
async def create_total_movie_budget_line(
    project_id: str,
    body: TotalMovieBudgetLineCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_TMB_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    line = await _create_one(db, project_id, current_user, body)
    db.add(AuditLog(user_id=current_user.id,
                    action=f"Total Movie Budget line added: {line.head_of_expense} / {line.sub_head_of_expense}"))
    await db.commit()
    await db.refresh(line)
    by_hsv, by_hs = await _paid_maps(db, project_id)
    return _to_out(line, _line_paid(line, by_hsv, by_hs))


@router.post("/projects/{project_id}/total-movie-budget/bulk", response_model=list[TotalMovieBudgetLineOut], status_code=201)
async def bulk_create_total_movie_budget_lines(
    project_id: str,
    body: TotalMovieBudgetBulkCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_TMB_EDIT_ROLES)),
):
    await assert_project_access(db, current_user, project_id)
    created: list[TotalMovieBudgetLine] = []
    for item in body.lines:
        created.append(await _create_one(db, project_id, current_user, item))
    db.add(AuditLog(user_id=current_user.id,
                    action=f"Total Movie Budget: {len(created)} line(s) added"))
    await db.commit()
    for l in created:
        await db.refresh(l)
    by_hsv, by_hs = await _paid_maps(db, project_id)
    return [_to_out(l, _line_paid(l, by_hsv, by_hs)) for l in created]


@router.patch("/total-movie-budget/{line_id}", response_model=TotalMovieBudgetLineOut)
async def update_total_movie_budget_line(
    line_id: str,
    body: TotalMovieBudgetLineUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_TMB_EDIT_ROLES)),
):
    line = (await db.execute(
        select(TotalMovieBudgetLine)
        .where(TotalMovieBudgetLine.id == line_id)
        .where(TotalMovieBudgetLine.deleted_at.is_(None))
    )).scalar_one_or_none()
    if not line:
        raise HTTPException(status_code=404, detail="Line not found")
    await assert_project_access(db, current_user, line.project_id)

    new_head = body.head_of_expense if body.head_of_expense is not None else line.head_of_expense
    new_sub = body.sub_head_of_expense if body.sub_head_of_expense is not None else line.sub_head_of_expense
    if body.head_of_expense is not None or body.sub_head_of_expense is not None:
        await _validate_pair(db, line.project_id, new_head, new_sub)

    if body.head_of_expense is not None:
        line.head_of_expense = body.head_of_expense
    if body.sub_head_of_expense is not None:
        line.sub_head_of_expense = body.sub_head_of_expense
    if body.description is not None:
        line.description = body.description
    if body.vendor_party is not None:
        line.vendor_party = body.vendor_party
    if body.budgeted_amount is not None:
        line.budgeted_amount = body.budgeted_amount

    await db.commit()
    await db.refresh(line)
    by_hsv, by_hs = await _paid_maps(db, line.project_id)
    return _to_out(line, _line_paid(line, by_hsv, by_hs))


@router.delete("/total-movie-budget/{line_id}")
async def delete_total_movie_budget_line(
    line_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(*_TMB_EDIT_ROLES)),
):
    from datetime import datetime
    line = (await db.execute(
        select(TotalMovieBudgetLine)
        .where(TotalMovieBudgetLine.id == line_id)
        .where(TotalMovieBudgetLine.deleted_at.is_(None))
    )).scalar_one_or_none()
    if not line:
        raise HTTPException(status_code=404, detail="Line not found")
    await assert_project_access(db, current_user, line.project_id)
    line.deleted_at = datetime.utcnow()
    await db.commit()
    return {"message": "Line deleted"}
