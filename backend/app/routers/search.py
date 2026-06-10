"""Global search across Payment Requisition entries.

Scoping:
  - ADMIN / PRODUCER / ACCOUNTANT → all projects
  - CASHIER / EXECUTIVE_PRODUCER → only projects they're assigned to (via ProjectAssignment)

Search columns (case-insensitive, ILIKE %q%):
  Entries: vendor_name, description, category, department, head_of_expense,
           sub_head_of_expense, particular_name, bank_account_name,
           pan_number, gst_number

The Budget Lines branch was removed — users only need to find Payment
Requisition entries from this dialog. Budget-line lookup happens inside
the Movie Budget surfaces directly.

Min query length is 2 chars (after strip). Results capped at `limit`.
"""
from decimal import Decimal
from pydantic import BaseModel as PydanticBase
from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload, noload

from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user
from app.dependencies.access import GLOBAL_ROLES
from app.models.user import User, ProjectAssignment
from app.models.entry import Entry
from app.models.project import Project
from app.models.budget_line import BudgetLine
from app.schemas.entry import EntryOut
from app.routers.entries import _entry_to_out
from app.services.entry_math import entry_spend_amount_expr
from sqlalchemy import func


router = APIRouter(tags=["search"])


class BudgetLineSearchRow(PydanticBase):
    id: str
    project_id: str
    project_name: str
    project_code: str
    head_of_expense: str
    sub_head_of_expense: str
    particular_name: str
    budgeted_amount: Decimal
    vendor_name: str
    pan_number: str
    gst_number: str
    bank_account_name: str
    bank_account_number: str
    ifsc_code: str
    description: str


class EntrySearchRow(PydanticBase):
    entry: EntryOut
    project_name: str
    project_code: str
    # Vendor/inventory code of the entry's linked budget line (if any).
    code: str | None = None


class VendorSummaryRow(PydanticBase):
    """Shown when the query matches a vendor/inventory code — the line's
    paid total, budget, and remaining."""
    budget_line_id: str
    code: str
    vendor_name: str
    kind: str
    project_name: str
    project_code: str
    given: Decimal      # amounts actually paid (PAID PRs)
    budget: Decimal
    remaining: Decimal


class SearchTruncated(PydanticBase):
    budget_lines: bool = False
    entries: bool = False


class SearchResponse(PydanticBase):
    budget_lines: list[BudgetLineSearchRow] = []
    entries: list[EntrySearchRow] = []
    vendor_summaries: list[VendorSummaryRow] = []
    truncated: SearchTruncated = SearchTruncated()


async def _assigned_project_ids(db: AsyncSession, user_id: str) -> list[str]:
    result = await db.execute(
        select(ProjectAssignment.project_id).where(ProjectAssignment.user_id == user_id)
    )
    return [row[0] for row in result.all()]


@router.get("/search", response_model=SearchResponse)
async def global_search(
    q: str = Query(..., description="Search text (min 2 chars after strip)"),
    limit: int = Query(20, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    needle = (q or "").strip()
    if len(needle) < 2:
        return SearchResponse()

    pattern = f"%{needle}%"

    # Project visibility scope
    project_id_filter = None
    if current_user.role not in GLOBAL_ROLES:
        assigned = await _assigned_project_ids(db, current_user.id)
        if not assigned:
            return SearchResponse()
        project_id_filter = assigned

    # Map project_id → (name, code) for both result sets in one fetch.
    proj_q = select(Project.id, Project.name, Project.code)
    if project_id_filter is not None:
        proj_q = proj_q.where(Project.id.in_(project_id_filter))
    proj_rows = (await db.execute(proj_q)).all()
    proj_lookup: dict[str, tuple[str, str]] = {
        pid: (name, code) for (pid, name, code) in proj_rows
    }

    # ── Entries ──────────────────────────────────────────────────────────────
    # Budget Lines branch removed — the global search dialog now exposes
    # only Payment Requisition entries. Budget-line lookup happens inside
    # the Movie Budget surfaces.
    e_q = (
        select(Entry)
        .options(
            # Load documents so search results can show the Bill / Agreement /
            # Aadhar-GST copy columns with clickable view links.
            selectinload(Entry.documents),
            noload(Entry.audit_logs),
            selectinload(Entry.created_by),
        )
        .where(Entry.deleted_at.is_(None))
        .where(
            or_(
                Entry.vendor_name.ilike(pattern),
                Entry.description.ilike(pattern),
                Entry.category.ilike(pattern),
                Entry.department.ilike(pattern),
                Entry.head_of_expense.ilike(pattern),
                Entry.sub_head_of_expense.ilike(pattern),
                Entry.particular_name.ilike(pattern),
                Entry.bank_account_name.ilike(pattern),
                Entry.pan_number.ilike(pattern),
                Entry.gst_number.ilike(pattern),
                Entry.contact_number.ilike(pattern),
                Entry.email.ilike(pattern),
                Entry.hsn_code.ilike(pattern),
            )
        )
        .order_by(Entry.created_at.desc())
        .limit(limit + 1)
    )
    if project_id_filter is not None:
        e_q = e_q.where(Entry.project_id.in_(project_id_filter))
    e_rows = (await db.execute(e_q)).scalars().all()
    e_truncated = len(e_rows) > limit
    e_rows = e_rows[:limit]

    # ── Code match ───────────────────────────────────────────────────────────
    # If the query matches a registered vendor/inventory CODE (e.g. "61002"),
    # surface ALL that line's entries plus a paid/budget/remaining summary.
    bl_q = (
        select(BudgetLine)
        .where(BudgetLine.deleted_at.is_(None))
        .where(BudgetLine.code.ilike(pattern))
        .limit(10)
    )
    if project_id_filter is not None:
        bl_q = bl_q.where(BudgetLine.project_id.in_(project_id_filter))
    matched_lines = (await db.execute(bl_q)).scalars().all()

    vendor_summaries: list[VendorSummaryRow] = []
    code_match_entries: list[Entry] = []
    for line in matched_lines:
        line_entries = (await db.execute(
            select(Entry)
            .options(
                selectinload(Entry.documents),
                noload(Entry.audit_logs),
                selectinload(Entry.created_by),
            )
            .where(Entry.budget_line_id == line.id)
            .where(Entry.deleted_at.is_(None))
            .order_by(Entry.created_at.desc())
        )).scalars().all()
        code_match_entries.extend(line_entries)
        given = Decimal((await db.execute(
            select(func.coalesce(func.sum(entry_spend_amount_expr()), 0))
            .where(Entry.budget_line_id == line.id)
            .where(Entry.deleted_at.is_(None))
        )).scalar() or 0)
        budget = line.budgeted_amount or Decimal(0)
        p_name, p_code = proj_lookup.get(line.project_id, ("Unknown", "—"))
        vendor_summaries.append(VendorSummaryRow(
            budget_line_id=line.id,
            code=line.code or "",
            vendor_name=line.vendor_name or line.particular_name,
            kind=line.kind,
            project_name=p_name,
            project_code=p_code,
            given=given,
            budget=budget,
            remaining=budget - given,
        ))

    # Merge text-matched + code-matched entries (dedupe by id, text first).
    by_id: dict[str, Entry] = {}
    for e in list(e_rows) + code_match_entries:
        by_id.setdefault(e.id, e)
    all_entries = list(by_id.values())

    # Stamp each entry with its budget line's code for the results' Code column.
    bl_ids = {e.budget_line_id for e in all_entries if e.budget_line_id}
    code_map: dict[str, str | None] = {}
    if bl_ids:
        code_map = {
            bid: code for (bid, code) in (await db.execute(
                select(BudgetLine.id, BudgetLine.code).where(BudgetLine.id.in_(bl_ids))
            )).all()
        }

    entries = []
    for e in all_entries:
        name, code = proj_lookup.get(e.project_id, ("Unknown", "—"))
        entries.append(EntrySearchRow(
            entry=_entry_to_out(e),
            project_name=name,
            project_code=code,
            code=code_map.get(e.budget_line_id),
        ))

    return SearchResponse(
        budget_lines=[],
        entries=entries,
        vendor_summaries=vendor_summaries,
        truncated=SearchTruncated(budget_lines=False, entries=e_truncated),
    )
