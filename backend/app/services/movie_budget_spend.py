"""Movie Budget v2 — live actuals aggregation.

The workbook stores only ESTIMATES (row amounts). Everything else — SPENT,
REMAINING, Summary TOTALs and the artist breakdown — is computed here per
request and returned in the GET-workbook response, never persisted on rows.

Spend = the base amount released (entry_math.entry_spend_amount_expr) —
GST/TDS excluded, partial-aware, advance-breakdown rows ignored.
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
from app.schemas.movie_budget import (
    ArtistBreakdownItem, ArtistSubHeadGroup, ArtistBreakdownOut,
)

_Z = Decimal("0.00")

# The taxonomy head whose registered vendors populate the artist breakdown.
ARTIST_HEAD = "Main Talent"


async def spent_maps(
    db: AsyncSession, project_id: str,
) -> tuple[
    dict[str, Decimal],
    dict[str, dict[str, Decimal]],
    dict[str, dict[str, dict[str, Decimal]]],
]:
    """Released-base spend for this project: by head, by head→sub, and the
    location-scoped head→sub→location map (only for entries with a location)."""
    rows = (await db.execute(
        select(
            Entry.head_of_expense,
            Entry.sub_head_of_expense,
            Entry.location,
            func.coalesce(func.sum(entry_spend_amount_expr()), 0),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .group_by(Entry.head_of_expense, Entry.sub_head_of_expense, Entry.location)
    )).all()
    by_head: dict[str, Decimal] = {}
    by_head_sub: dict[str, dict[str, Decimal]] = {}
    by_head_sub_loc: dict[str, dict[str, dict[str, Decimal]]] = {}
    for h, s, loc, amt in rows:
        amt = Decimal(amt or 0)
        if amt == 0 or not h:
            continue
        ss = s or ""
        by_head[h] = by_head.get(h, _Z) + amt
        subs = by_head_sub.setdefault(h, {})
        subs[ss] = subs.get(ss, _Z) + amt
        # Location-scoped, keyed by location or "" for un-located entries — so
        # a base un-located tab shows only general spend and each location tab
        # shows its own (no double counting).
        ll = loc or ""
        locs = by_head_sub_loc.setdefault(h, {}).setdefault(ss, {})
        locs[ll] = locs.get(ll, _Z) + amt
    return by_head, by_head_sub, by_head_sub_loc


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


async def artist_breakdown(db: AsyncSession, project_id: str) -> ArtistBreakdownOut:
    """Artist breakdown grouped by Main Talent sub-head.

    Each sub-head (Director, Lead Female Artist, …) carries a COMBINED budget
    (Σ vendor budgeted_amount under that sub) and the registered artists
    beneath it, each with their own released-base spent. The same sub
    registered twice (e.g. two Lead Females) naturally shows two artist rows
    under one combined budget. Remaining = budget − spent (non-negative since
    spend is base-only). Plus a project-level consolidated total.
    """
    lines = (await db.execute(
        select(BudgetLine)
        .where(BudgetLine.project_id == project_id)
        .where(BudgetLine.deleted_at.is_(None))
        .where(BudgetLine.head_of_expense == ARTIST_HEAD)
        .order_by(BudgetLine.sub_head_of_expense, BudgetLine.particular_name)
    )).scalars().all()
    if not lines:
        return ArtistBreakdownOut()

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

    groups: dict[str, ArtistSubHeadGroup] = {}
    order: list[str] = []
    for l in lines:
        sub = l.sub_head_of_expense or "—"
        if sub not in groups:
            groups[sub] = ArtistSubHeadGroup(sub_head=sub)
            order.append(sub)
        g = groups[sub]
        budgeted = Decimal(l.budgeted_amount or 0)
        spent = paid.get(l.id, _Z)
        g.artists.append(ArtistBreakdownItem(
            budget_line_id=l.id,
            artist_name=l.particular_name or l.vendor_name or "—",
            sub_head_of_expense=sub,
            budgeted_amount=budgeted,
            spent=spent,
            remaining=budgeted - spent,
        ))
        g.budgeted_amount += budgeted
        g.spent += spent

    total_b = total_s = _Z
    out_groups: list[ArtistSubHeadGroup] = []
    for sub in order:
        g = groups[sub]
        g.remaining = g.budgeted_amount - g.spent
        total_b += g.budgeted_amount
        total_s += g.spent
        out_groups.append(g)

    return ArtistBreakdownOut(
        groups=out_groups,
        total_budgeted=total_b,
        total_spent=total_s,
        total_remaining=total_b - total_s,
    )
