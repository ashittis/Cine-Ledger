"""Movie Budget v2 — live actuals aggregation.

The workbook stores only ESTIMATES (row amounts). Everything else — SPENT,
REMAINING, Summary TOTALs and the ATL artist breakdown — is computed here per
request and returned in the GET-workbook response, never persisted on rows.

Spend follows the budget-plane invariant (entry_math): an entry counts only
when its parent PR is PAID, excluding advance-breakdown reconciliation rows.
"""
from decimal import Decimal

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entry import Entry
from app.models.budget_line import BudgetLine
from app.models.movie_budget import (
    MovieBudgetRow, MovieBudgetSection, MovieBudgetRowType, MovieBudgetSectionType,
)
from app.services.entry_math import entry_spend_amount_expr
from app.schemas.movie_budget import ArtistBreakdownItem

_Z = Decimal("0.00")

# The taxonomy head whose registered vendors populate the ATL artist breakdown.
ARTIST_HEAD = "Main Talent"


async def spent_maps(
    db: AsyncSession, project_id: str,
) -> tuple[dict[str, Decimal], dict[str, dict[str, Decimal]]]:
    """PAID-PR spend for this project, keyed by head and by head→sub."""
    rows = (await db.execute(
        select(
            Entry.head_of_expense,
            Entry.sub_head_of_expense,
            func.coalesce(func.sum(entry_spend_amount_expr()), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.head_of_expense, Entry.sub_head_of_expense)
    )).all()
    by_head: dict[str, Decimal] = {}
    by_head_sub: dict[str, dict[str, Decimal]] = {}
    for h, s, amt in rows:
        amt = Decimal(amt or 0)
        if amt == 0 or not h:
            continue
        by_head[h] = by_head.get(h, _Z) + amt
        subs = by_head_sub.setdefault(h, {})
        ss = s or ""
        subs[ss] = subs.get(ss, _Z) + amt
    return by_head, by_head_sub


async def estimate_by_head(db: AsyncSession, project_id: str) -> dict[str, Decimal]:
    """Σ DATA-row amount per head across DETAIL + LOCATION_BLOCK sections.

    Feeds the Summary tab's TOTAL column. SUMMARY / ARTIST_BREAKDOWN / CUSTOM
    sections are excluded so nothing is double counted.
    """
    rows = (await db.execute(
        select(
            MovieBudgetRow.head_of_expense,
            func.coalesce(func.sum(MovieBudgetRow.amount), 0),
        )
        .join(MovieBudgetSection, MovieBudgetSection.id == MovieBudgetRow.section_id)
        .where(MovieBudgetSection.project_id == project_id)
        .where(MovieBudgetSection.section_type.in_(
            [MovieBudgetSectionType.DETAIL, MovieBudgetSectionType.LOCATION_BLOCK]
        ))
        .where(MovieBudgetRow.row_type == MovieBudgetRowType.DATA)
        .where(MovieBudgetRow.deleted_at.is_(None))
        .where(MovieBudgetRow.head_of_expense.is_not(None))
        .group_by(MovieBudgetRow.head_of_expense)
    )).all()
    return {h: Decimal(amt or 0) for h, amt in rows if h}


async def artist_breakdown(db: AsyncSession, project_id: str) -> list[ArtistBreakdownItem]:
    """Registered artists = budget lines under head Main Talent, with per-line
    PAID-PR spend (entries are linked to their budget line)."""
    lines = (await db.execute(
        select(BudgetLine)
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
        .where(BudgetLine.head_of_expense == ARTIST_HEAD)
        .order_by(BudgetLine.sub_head_of_expense, BudgetLine.particular_name)
    )).scalars().all()
    if not lines:
        return []

    paid_rows = (await db.execute(
        select(
            Entry.budget_line_id,
            func.coalesce(func.sum(entry_spend_amount_expr()), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .where(Entry.budget_line_id.is_not(None))
        .group_by(Entry.budget_line_id)
    )).all()
    paid = {bl_id: Decimal(amt or 0) for bl_id, amt in paid_rows}

    items: list[ArtistBreakdownItem] = []
    for l in lines:
        budgeted = Decimal(l.budgeted_amount or 0)
        spent = paid.get(l.id, _Z)
        items.append(ArtistBreakdownItem(
            budget_line_id=l.id,
            artist_name=l.particular_name or l.vendor_name or "—",
            sub_head_of_expense=l.sub_head_of_expense,
            budgeted_amount=budgeted,
            spent=spent,
            remaining=budgeted - spent,
        ))
    return items
