from datetime import date as date_type
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user
from app.models.user import User, Role, ProjectAssignment
from app.models.project import Project
from app.models.entry import Entry, EntryStatus
from app.services.excel_service import (
    generate_daily_sheet, local_sheet_path, SHEETS_DIR,
    build_pr_workbook_xlsx, build_pending_pr_workbook_xlsx,
)

router = APIRouter(prefix="/projects", tags=["sheets"])


async def _assert_access(db: AsyncSession, current_user: User, project_id: str):
    if current_user.role in [Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM]:
        return
    result = await db.execute(
        select(ProjectAssignment)
        .where(ProjectAssignment.user_id == current_user.id)
        .where(ProjectAssignment.project_id == project_id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=403, detail="Not assigned to this project")


@router.get("/{project_id}/sheet/{sheet_date}")
async def get_daily_sheet(
    project_id: str,
    sheet_date: date_type,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _assert_access(db, current_user, project_id)
    date_str = sheet_date.strftime("%Y-%m-%d")
    path = local_sheet_path(project_id, date_str)
    if path.exists():
        return {"sheet_url": f"/api/v1/projects/{project_id}/sheet/{date_str}/download",
                "sheet_exists": True, "date": date_str}
    return {"sheet_url": None, "sheet_exists": False, "date": date_str}


@router.get("/{project_id}/sheet/{sheet_date}/download")
async def download_sheet(
    project_id: str,
    sheet_date: date_type,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _assert_access(db, current_user, project_id)
    date_str = sheet_date.strftime("%Y-%m-%d")
    path = local_sheet_path(project_id, date_str)
    if not path.exists():
        await generate_daily_sheet(project_id, sheet_date)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Sheet not available")
    return FileResponse(
        path=str(path),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename=f"SVC_{date_str}.xlsx",
    )


@router.get("/{project_id}/sheets")
async def list_sheets(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _assert_access(db, current_user, project_id)
    # Count entries per date for this project
    counts_result = await db.execute(
        select(Entry.entry_date, func.count(Entry.id).label("cnt"))
        .where(Entry.project_id == project_id)
        .group_by(Entry.entry_date)
    )
    entry_counts: dict[str, int] = {
        row.entry_date.strftime("%Y-%m-%d"): row.cnt for row in counts_result
    }
    # Build set of dates that have files on disk
    project_dir = SHEETS_DIR / project_id
    file_dates: set[str] = set()
    if project_dir.exists():
        file_dates = {f.stem for f in project_dir.glob("*.xlsx")}
    # Union of file dates and entry dates
    all_dates = sorted(file_dates | set(entry_counts.keys()), reverse=True)
    result = []
    for d in all_dates:
        exists = d in file_dates
        result.append({
            "date": d,
            "exists": exists,
            "download_url": f"/api/v1/projects/{project_id}/sheet/{d}/download" if exists else None,
            "entry_count": entry_counts.get(d, 0),
        })
    return result


@router.post("/{project_id}/sheet/{sheet_date}/regenerate")
async def regenerate_sheet(
    project_id: str,
    sheet_date: date_type,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await _assert_access(db, current_user, project_id)
    background_tasks.add_task(generate_daily_sheet, project_id, sheet_date)
    return {"message": "Sheet regeneration queued"}


@router.post("/{project_id}/sheet/{sheet_date}/send-email")
async def send_sheet_email(
    project_id: str,
    sheet_date: date_type,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role != Role.ADMIN:
        raise HTTPException(status_code=403, detail="Admin only")
    # Import here to avoid circular imports at module load
    from app.scheduler import send_sheet_for_project
    background_tasks.add_task(send_sheet_for_project, project_id, sheet_date)
    return {"message": "Email send queued"}


# ── Payment Requisition listing + per-PR download ───────────────────────
# The user-facing "Payment Requisition Sheets" surface groups entries by
# `payment_req_no` instead of by `entry_date`. Drafts (entries with no PR
# yet) don't appear — they live in the New Payment Requisition page until
# the cashier hits Save All and stamps them.


@router.get("/{project_id}/payment-requisitions")
async def list_payment_requisitions(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List stamped PRs for this project, newest first.

    Each row: {pr_number, entry_count, primary_date, last_updated, download_url}.
    `primary_date` is the most recent `entry_date` among the PR's entries —
    used for the card subtitle ("4 entries · 27 May 2026").
    """
    await _assert_access(db, current_user, project_id)
    rows = (await db.execute(
        select(
            Entry.payment_req_no,
            func.max(Entry.payment_req_id).label("pr_id"),
            func.count(Entry.id).label("cnt"),
            func.max(Entry.entry_date).label("primary_date"),
            func.max(Entry.updated_at).label("last_updated"),
        )
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .where(Entry.payment_req_no.is_not(None))
        .group_by(Entry.payment_req_no)
        .order_by(Entry.payment_req_no.desc())
    )).all()
    return [
        {
            "pr_number": int(r.payment_req_no),
            # All entries in a PR share the same payment_req_id — surfaced so the
            # PR Sheets "View" can open the in-app PR detail page.
            "pr_id": r.pr_id,
            "entry_count": int(r.cnt),
            "primary_date": r.primary_date.strftime("%Y-%m-%d") if r.primary_date else None,
            "last_updated": r.last_updated.isoformat() if r.last_updated else None,
            "download_url": f"/api/v1/projects/{project_id}/payment-requisitions/{int(r.payment_req_no)}.xlsx",
        }
        for r in rows
    ]


# ── Pending PR — stamped entries whose payment hasn't been released ─────


@router.get("/{project_id}/payment-requisitions/pending")
async def list_pending_pr_entries(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Per-budget-line aggregation of every stamped PR whose payment is not
    yet released. One row per particular — even if multiple entries link
    to the same line — with running totals.

    Filter on the underlying entry set:
        payment_req_no IS NOT NULL AND released_at IS NULL.

    Each row carries:
        budgeted   — from BudgetLine.budgeted_amount
        paid       — Σ amount_to_be_paid of entries already RELEASED
        pending    — Σ amount_to_be_paid of entries in THIS list
        remaining  — budgeted - paid - pending  (true headroom after
                     releasing every pending entry currently sitting here)
        pending_entry_count

    Sorted by head_of_expense, particular_name. Entries with
    `budget_line_id IS NULL` (legacy/unlinked) collapse into a single
    "Unlinked" row so the user still sees their pending workload.
    """
    await _assert_access(db, current_user, project_id)
    # Lazy import to avoid the routers ↔ services cycle.
    from app.routers.budget import _released_paid_map
    from app.models.budget_line import BudgetLine
    from decimal import Decimal as _D

    _Z = _D("0.00")

    pending_entries = (await db.execute(
        select(Entry)
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .where(Entry.payment_req_no.is_not(None))
        .where(Entry.released_at.is_(None))
    )).scalars().all()

    # Bucket pending entries by budget_line_id (None = unlinked).
    pending_by_line: dict[str | None, _D] = {}
    count_by_line: dict[str | None, int] = {}
    for e in pending_entries:
        key = e.budget_line_id
        pending_by_line[key] = pending_by_line.get(key, _Z) + (e.amount_to_be_paid or _Z)
        count_by_line[key] = count_by_line.get(key, 0) + 1

    # Load the BudgetLine rows we actually reference + the released totals.
    referenced_ids = {k for k in pending_by_line.keys() if k is not None}
    lines_by_id: dict[str, BudgetLine] = {}
    released_by_line: dict[str, _D] = {}
    if referenced_ids:
        lines = (await db.execute(
            select(BudgetLine)
            .where(BudgetLine.id.in_(referenced_ids))
            .where(BudgetLine.deleted_at.is_(None))
        )).scalars().all()
        lines_by_id = {l.id: l for l in lines}
        released_by_line = await _released_paid_map(db, project_id)

    rows: list[dict] = []
    for line_id, pending_amt in pending_by_line.items():
        if line_id is None:
            rows.append({
                "budget_line_id": None,
                "head_of_expense": "Unlinked",
                "sub_head_of_expense": None,
                "particular_name": "(no budget line)",
                "vendor_name": None,
                "budgeted": str(_Z),
                "paid": str(_Z),
                "pending": str(pending_amt),
                "remaining": str(-pending_amt),
                "pending_entry_count": count_by_line[line_id],
            })
            continue
        line = lines_by_id.get(line_id)
        # Line was soft-deleted after the entry was stamped — fall back to
        # what the entry itself recorded so the row still renders sanely.
        if not line:
            sample = next(e for e in pending_entries if e.budget_line_id == line_id)
            rows.append({
                "budget_line_id": line_id,
                "head_of_expense": sample.head_of_expense or "Unknown",
                "sub_head_of_expense": sample.sub_head_of_expense,
                "particular_name": sample.particular_name or "(deleted budget line)",
                "vendor_name": sample.vendor_name,
                "budgeted": str(_Z),
                "paid": str(_Z),
                "pending": str(pending_amt),
                "remaining": str(-pending_amt),
                "pending_entry_count": count_by_line[line_id],
            })
            continue
        budgeted = line.budgeted_amount or _Z
        paid = released_by_line.get(line_id, _Z)
        rows.append({
            "budget_line_id": line_id,
            "head_of_expense": line.head_of_expense,
            "sub_head_of_expense": line.sub_head_of_expense,
            "particular_name": line.particular_name,
            "vendor_name": line.vendor_name or None,
            "budgeted": str(budgeted),
            "paid": str(paid),
            "pending": str(pending_amt),
            "remaining": str(budgeted - paid - pending_amt),
            "pending_entry_count": count_by_line[line_id],
        })

    rows.sort(key=lambda r: (
        (r["head_of_expense"] or "").lower(),
        (r["particular_name"] or "").lower(),
    ))
    return {"rows": rows}


@router.get("/{project_id}/payment-requisitions/pending-entries")
async def list_pending_pr_entries_flat(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Flat per-entry list of every stamped PR entry that still has a
    non-zero Pending Amount (pending_amount != 0). One row per party/entry —
    what the Pending PR screen shows so the accountant sees exactly which
    parties still have something pending to pay.

    Filter: payment_req_no IS NOT NULL AND pending_amount != 0.
    """
    await _assert_access(db, current_user, project_id)
    from decimal import Decimal as _D

    entries = (await db.execute(
        select(Entry)
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .where(Entry.payment_req_no.is_not(None))
        .where(Entry.pending_amount != _D("0"))
        .order_by(Entry.payment_req_no.desc(), Entry.entry_number.asc())
    )).scalars().all()

    rows = [{
        "entry_id": e.id,
        "payment_req_no": e.payment_req_no,
        "entry_date": e.entry_date.isoformat() if e.entry_date else None,
        "party": e.particular_name or e.vendor_name or "—",
        "vendor_name": e.vendor_name or None,
        "head_of_expense": e.head_of_expense,
        "sub_head_of_expense": e.sub_head_of_expense,
        "total_bill_amount": str(e.total_bill_amount or _D("0")),
        "advance_paid": str(e.advance_paid or _D("0")),
        "balance_amt_payable": str(e.balance_amt_payable or _D("0")),
        "amount_to_be_paid": str(e.amount_to_be_paid or _D("0")),
        "pending_amount": str(e.pending_amount or _D("0")),
        "status": e.status.value if hasattr(e.status, "value") else e.status,
    } for e in entries]
    return {"rows": rows}


@router.get("/{project_id}/payment-requisitions/pending.xlsx")
async def download_pending_pr_xlsx(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Excel of every stamped-but-unreleased entry across the project."""
    await _assert_access(db, current_user, project_id)
    xlsx_bytes = await build_pending_pr_workbook_xlsx(project_id)
    if not xlsx_bytes:
        raise HTTPException(status_code=404, detail="No pending entries")
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="pending-pr.xlsx"'},
    )


@router.get("/{project_id}/payment-requisitions/{pr_no}.xlsx")
async def download_payment_requisition_xlsx(
    project_id: str,
    pr_no: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate (in-memory) and return the .xlsx for a single PR."""
    await _assert_access(db, current_user, project_id)
    xlsx_bytes = await build_pr_workbook_xlsx(project_id, pr_no)
    if not xlsx_bytes:
        raise HTTPException(status_code=404, detail="No entries for this PR")
    filename = f"PR-{str(pr_no).zfill(3)}.xlsx"
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
