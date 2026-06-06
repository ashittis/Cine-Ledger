"""
Generates the daily expense sheet Excel matching the production format.
Saves locally to uploads/sheets/{project_id}/{date}.xlsx.
Also uploads to S3 if configured.
"""
import io
from pathlib import Path
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.entry import Entry, EntryStatus
from app.models.project import Project
from app.models.document import Document, DocumentType
from app.models.payment_requisition import PaymentRequisition, PRStatus, PRType
from app.models.pr_approval_step import PRApprovalStep, PRStepStatus
from app.models.user import Role

NAVY = "1A2B4A"
WHITE = "FFFFFF"
LIGHT_GRAY = "F3F4F6"
# Light blue used by the production house's existing paper format
# (matches the column-header band in the user's sample sheet).
LIGHT_BLUE = "B4D2E7"
STATUS_COLORS = {
    EntryStatus.PENDING:          "FEF3C7",
    EntryStatus.UNDER_REVIEW:     "DBEAFE",
    EntryStatus.APPROVED:         "DCFCE7",
    EntryStatus.FLAGGED:          "FEE2E2",
    EntryStatus.PAYMENT_RELEASED: "BBF7D0",
}

# (key, header label, width). `key` drives data mapping; "amount" keys are
# rendered as INR currency and summed in the totals row. Column letters are
# derived from position so the layout can be re-ordered safely.
# Columns match the production-house Payment Requisition template: Party Name
# (particular), the three GST components shown separately (CGST/SGST/IGST), a
# manual Pending column, and a free-text Remarks column. The "GST NUMBER" column
# (gst_number) is the GST registration NUMBER (text), distinct from the tax
# amounts. The per-row Date column is intentionally NOT here — the date is shown
# in the header block (Date / Raised row), matching the client template which
# goes SR. no → Party Name directly.
COLUMNS = [
    ("sr_no",            "SR. no",                  6),
    ("particular_name",  "Party Name",             22),
    ("category",         "Head of Expenses",       24),
    ("description",      "Description",            38),
    ("budget_allocated", "Budget",                 14),
    ("total_bill_amount", "Total Bill Received",   16),
    ("advance_paid",     "Advanced /Paid Till Date", 16),
    ("balance_amt_payable", "Balance Amt Payable", 16),
    ("amount_to_be_paid", "Amount to be paid now", 18),
    ("pending_amount",   "Pending Amount",         16),
    ("cgst_amount",      "CGST",                   12),
    ("sgst_amount",      "SGST",                   12),
    ("igst_amount",      "IGST",                   12),
    ("tds_amount",       "TDS",                    11),
    ("net_payable",      "Net Payable",            14),
    ("bank_account_name", "Beneficiary account name", 22),
    ("bank_account_number", "Beneficiary Account number", 20),
    ("ifsc_code",        "IFSC code",              14),
    ("pan_number",       "PAN NO.",                14),
    ("gst_number",       "GST NUMBER",             18),
    ("bill_copy",        "BILL COPY",              14),
    ("aadhar_gst_copy",  "ADHAR COPY/GST CERTIFICATE COPY", 24),
    ("agreement_copy",   "AGREEMENT COPY",         18),
    ("remarks",          "REMARKS",                26),
]

# Map per-row doc-type Excel column keys → DocumentType enum value used in
# `doc_map`. Adding a new doc-type column is a one-line edit here.
_DOC_COL_TO_TYPE = {
    "bill_copy":       DocumentType.BILL_COPY.value,
    "aadhar_gst_copy": DocumentType.AADHAR_GST_COPY.value,
    "agreement_copy":  DocumentType.AGREEMENT_COPY.value,
}

AMOUNT_KEYS = {
    "budget_allocated", "total_bill_amount", "advance_paid", "balance_amt_payable",
    "amount_to_be_paid", "pending_amount",
    "cgst_amount", "sgst_amount", "igst_amount",
    "tds_amount", "net_payable",
}
INR_FMT = '[$₹-en-IN]#,##,##0.00'

# key -> column letter (e.g. "gst_amount" -> "J")
COL_LETTER = {key: get_column_letter(i + 1) for i, (key, _, _) in enumerate(COLUMNS)}
LAST_COL = get_column_letter(len(COLUMNS))

thin = Side(style="thin")
medium = Side(style="medium")
all_borders = Border(left=thin, right=thin, top=thin, bottom=thin)
header_border = Border(left=medium, right=medium, top=medium, bottom=medium)

# Local storage directory
SHEETS_DIR = Path(__file__).parent.parent.parent / "uploads" / "sheets"


def local_sheet_path(project_id: str, date_str: str) -> Path:
    d = SHEETS_DIR / project_id
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{date_str}.xlsx"


def _navy_fill():
    return PatternFill("solid", fgColor=NAVY)


def _color_fill(hex_color: str):
    return PatternFill("solid", fgColor=hex_color)


def _entry_gst_total(entry) -> Decimal:
    """CGST + SGST + IGST. The production-house format collapses the three
    components into one money column titled 'GST'."""
    return (
        Decimal(str(entry.cgst_amount or 0))
        + Decimal(str(entry.sgst_amount or 0))
        + Decimal(str(entry.igst_amount or 0))
    )


def _build_workbook(
    project: Project,
    entries: list,
    sheet_date: date,
    doc_map: dict[str, dict[str, tuple[str, str]]] | None = None,
) -> bytes:
    """doc_map: {entry_id: {doc_type: (filename, url)}}"""
    doc_map = doc_map or {}
    wb = Workbook()
    ws = wb.active
    ws.title = f"{project.code}"

    # Pick the Payment Requisition number for the header. Prefer the highest
    # PR stamped on the entries in this sheet; if none are stamped yet, fall
    # back to the project's next pending PR (matches the badge the cashier
    # sees on screen for a draft sheet).
    stamped_prs = [int(e.payment_req_no) for e in entries if e.payment_req_no]
    pr_display = (
        max(stamped_prs) if stamped_prs
        else int(project.next_payment_req_no or 1)
    )

    # ── Header block (rows 1-4) — black bold against white, matches sample ──
    for row, text in [
        (1, f"Company Name: {project.production_house_name or 'Sri Venkateshwara Creations Pvt Ltd'}"),
        (2, f"Movie Name :{project.code}"),
        (3, f"Payment Requisition No - {pr_display}"),
        (4, f"Date -   {sheet_date.strftime('%d-%m-%Y')}"),
    ]:
        ws.merge_cells(f"A{row}:{LAST_COL}{row}")
        cell = ws[f"A{row}"]
        cell.value = text
        cell.font = Font(name="Calibri", bold=True, size=12 if row == 1 else 11, color="000000")
        cell.alignment = Alignment(horizontal="left", vertical="center")
        ws.row_dimensions[row].height = 20

    # ── Column headers (row 5) — light blue band, bold black labels ──
    hfill = _color_fill(LIGHT_BLUE)
    hfont = Font(name="Calibri", bold=True, color="000000", size=11)
    halign = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for key, col_name, col_width in COLUMNS:
        col_letter = COL_LETTER[key]
        cell = ws[f"{col_letter}5"]
        cell.value = col_name
        cell.fill = hfill
        cell.font = hfont
        cell.alignment = halign
        cell.border = all_borders
        ws.column_dimensions[col_letter].width = col_width
    ws.row_dimensions[5].height = 40

    # Excel "filter arrow" affordance over the header row.
    ws.auto_filter.ref = f"A5:{LAST_COL}5"

    # ── Data rows ─────────────────────────────────────────────────────────
    link_font = Font(name="Calibri", size=10, color="0563C1", underline="single")
    missing_font = Font(name="Calibri", size=10, color="AAAAAA")
    row_idx = 6
    for sr, entry in enumerate(entries, start=1):
        rfont = Font(name="Calibri", size=10, color="000000")
        edocs = doc_map.get(entry.id, {})
        values = {
            "sr_no": sr,
            "particular_name": entry.particular_name or "",
            "category": entry.head_of_expense or entry.category,
            "description": entry.description,
            "budget_allocated": float(entry.budget_allocated or 0),
            "total_bill_amount": float(entry.total_bill_amount),
            "advance_paid": float(entry.advance_paid or 0),
            "balance_amt_payable": float(entry.balance_amt_payable),
            "amount_to_be_paid": float(entry.amount_to_be_paid),
            "pending_amount": float(entry.pending_amount or 0),
            "cgst_amount": float(entry.cgst_amount or 0),
            "sgst_amount": float(entry.sgst_amount or 0),
            "igst_amount": float(entry.igst_amount or 0),
            "tds_amount": float(entry.tds_amount or 0),
            "net_payable": float(entry.net_payable),
            "bank_account_name": entry.bank_account_name,
            "bank_account_number": entry.bank_account_number,
            "ifsc_code": entry.ifsc_code,
            "pan_number": entry.pan_number,
            "gst_number": entry.gst_number,
            "remarks": entry.remarks or "",
        }
        for key, _, _ in COLUMNS:
            cell = ws[f"{COL_LETTER[key]}{row_idx}"]
            cell.border = all_borders

            if key in _DOC_COL_TO_TYPE:
                doc = edocs.get(_DOC_COL_TO_TYPE[key])
                if doc:
                    filename, url = doc
                    cell.value = filename
                    if url:
                        cell.hyperlink = url
                        cell.font = link_font
                    else:
                        cell.font = rfont
                else:
                    cell.value = ""
                    cell.font = missing_font
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
                continue

            cell.value = values[key]
            cell.font = rfont
            if key in AMOUNT_KEYS:
                cell.number_format = INR_FMT
                cell.alignment = Alignment(horizontal="right", vertical="center")
            elif key == "sr_no":
                cell.alignment = Alignment(horizontal="center", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        ws.row_dimensions[row_idx].height = 24
        row_idx += 1

    # ── Totals row — bold "Total" label + summed amounts, plain background ──
    medium_top = Border(top=medium, bottom=thin, left=thin, right=thin)
    tfont = Font(name="Calibri", bold=True, color="000000", size=11)
    label_cell = ws[f"{COL_LETTER['ifsc_code']}{row_idx}"]
    label_cell.value = "Total"
    label_cell.font = tfont
    label_cell.border = medium_top
    label_cell.alignment = Alignment(horizontal="right", vertical="center")

    for key, _, _ in COLUMNS:
        cell = ws[f"{COL_LETTER[key]}{row_idx}"]
        cell.border = medium_top
        if key in AMOUNT_KEYS:
            total = sum(
                (Decimal(str(values_get(e, key))) for e in entries), Decimal(0)
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            cell.value = float(total)
            cell.font = tfont
            cell.number_format = INR_FMT
            cell.alignment = Alignment(horizontal="right", vertical="center")
    ws.row_dimensions[row_idx].height = 22

    # ── Footer signature block (roles only, blank name lines) ─────────────
    footer_row = row_idx + 3
    approvals = [
        ("sr_no",               "Prepared by\n\n\nAccountant"),
        ("description",         "Authorised by\n\n\nAudit"),
        ("balance_amt_payable", "1st Approval by\n\n\nFinance Controller"),
        ("net_payable",         "2nd Approval by\n\n\nExecutive Producer"),
        ("ifsc_code",           "4th Approval by\n\n\nCEO"),
        ("bill_copy",           "Final Approval By\n\n\nChairman"),
    ]
    afont = Font(name="Calibri", italic=True, size=10, color="404040")
    for key, text in approvals:
        cell = ws[f"{COL_LETTER[key]}{footer_row}"]
        cell.value = text
        cell.font = afont
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[footer_row].height = 60
    ws.freeze_panes = "A6"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def values_get(entry, key: str):
    """Resolve a column key against an Entry row, including the synthetic
    `gst_total_amount` (CGST+SGST+IGST)."""
    if key == "gst_total_amount":
        return _entry_gst_total(entry)
    return getattr(entry, key, 0) or 0


_PENDING_PR_COLUMNS: list[tuple[str, str, int]] = [
    ("head_of_expense",      "Head of Expense", 26),
    ("sub_head_of_expense",  "Sub Head",        20),
    ("particular_name",      "Particular",      26),
    ("vendor_name",          "Vendor",          22),
    ("budgeted",             "Budgeted",        16),
    ("paid",                 "Paid (Released)", 16),
    ("pending",              "Pending",         16),
    ("remaining",            "Remaining",       16),
    ("pending_entry_count",  "# Pending",       10),
]
_PENDING_PR_AMOUNT_KEYS = {"budgeted", "paid", "pending", "remaining"}


async def build_pending_pr_workbook_xlsx(project_id: str) -> bytes | None:
    """Generate the .xlsx for the "Pending PR" surface — one row per
    budget-line particular that has at least one stamped-but-unreleased
    entry. Mirrors the on-screen aggregation exactly.

    Returns None if no pending entries exist (page shows empty state
    and the route 404s).

    Columns: Head | Sub Head | Particular | Vendor | Budgeted | Paid |
    Pending | Remaining | # Pending. Per-row arithmetic:
        budgeted   — BudgetLine.budgeted_amount
        paid       — Σ amount_to_be_paid where released_at IS NOT NULL
        pending    — Σ amount_to_be_paid of entries in this list
        remaining  — budgeted - paid - pending
    """
    from app.models.budget_line import BudgetLine

    async with AsyncSessionLocal() as db:
        project = (await db.execute(
            select(Project).where(Project.id == project_id)
        )).scalar_one_or_none()
        if not project:
            return None

        pending_entries = (await db.execute(
            select(Entry)
            .where(Entry.project_id == project_id)
            .where(Entry.deleted_at.is_(None))
            .where(Entry.payment_req_no.is_not(None))
            .where(Entry.released_at.is_(None))
        )).scalars().all()
        if not pending_entries:
            return None

        # Same aggregation shape as the JSON endpoint in routers/sheets.py.
        pending_by_line: dict[str | None, Decimal] = {}
        count_by_line: dict[str | None, int] = {}
        for e in pending_entries:
            key = e.budget_line_id
            pending_by_line[key] = pending_by_line.get(key, Decimal(0)) + (e.amount_to_be_paid or Decimal(0))
            count_by_line[key] = count_by_line.get(key, 0) + 1

        referenced_ids = {k for k in pending_by_line.keys() if k is not None}
        lines_by_id: dict[str, BudgetLine] = {}
        released_by_line: dict[str, Decimal] = {}
        if referenced_ids:
            lines = (await db.execute(
                select(BudgetLine)
                .where(BudgetLine.id.in_(referenced_ids))
                .where(BudgetLine.deleted_at.is_(None))
            )).scalars().all()
            lines_by_id = {l.id: l for l in lines}

            from sqlalchemy import func
            released_rows = (await db.execute(
                select(
                    Entry.budget_line_id,
                    func.coalesce(func.sum(Entry.amount_to_be_paid), 0),
                )
                .where(Entry.project_id == project_id)
                .where(Entry.budget_line_id.is_not(None))
                .where(Entry.deleted_at.is_(None))
                .where(Entry.released_at.is_not(None))
                .group_by(Entry.budget_line_id)
            )).all()
            released_by_line = {r[0]: Decimal(r[1]) for r in released_rows}

        rows: list[dict] = []
        for line_id, pending_amt in pending_by_line.items():
            if line_id is None:
                rows.append({
                    "head_of_expense": "Unlinked",
                    "sub_head_of_expense": "",
                    "particular_name": "(no budget line)",
                    "vendor_name": "",
                    "budgeted": Decimal(0),
                    "paid": Decimal(0),
                    "pending": pending_amt,
                    "remaining": -pending_amt,
                    "pending_entry_count": count_by_line[line_id],
                })
                continue
            line = lines_by_id.get(line_id)
            if not line:
                sample = next(e for e in pending_entries if e.budget_line_id == line_id)
                rows.append({
                    "head_of_expense": sample.head_of_expense or "Unknown",
                    "sub_head_of_expense": sample.sub_head_of_expense or "",
                    "particular_name": sample.particular_name or "(deleted budget line)",
                    "vendor_name": sample.vendor_name or "",
                    "budgeted": Decimal(0),
                    "paid": Decimal(0),
                    "pending": pending_amt,
                    "remaining": -pending_amt,
                    "pending_entry_count": count_by_line[line_id],
                })
                continue
            budgeted = line.budgeted_amount or Decimal(0)
            paid = released_by_line.get(line_id, Decimal(0))
            rows.append({
                "head_of_expense": line.head_of_expense,
                "sub_head_of_expense": line.sub_head_of_expense or "",
                "particular_name": line.particular_name,
                "vendor_name": line.vendor_name or "",
                "budgeted": budgeted,
                "paid": paid,
                "pending": pending_amt,
                "remaining": budgeted - paid - pending_amt,
                "pending_entry_count": count_by_line[line_id],
            })

        rows.sort(key=lambda r: (
            (r["head_of_expense"] or "").lower(),
            (r["particular_name"] or "").lower(),
        ))

    # ── Render workbook (modelled on build_total_movie_budget_xlsx) ──
    wb = Workbook()
    ws = wb.active
    ws.title = "Pending PR"

    n_cols = len(_PENDING_PR_COLUMNS)

    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=n_cols)
    title = ws.cell(row=1, column=1)
    title.value = f"{project.name or ''}  ·  Pending Payment Requisitions"
    title.font = Font(name="Calibri", size=14, bold=True, color=WHITE)
    title.alignment = Alignment(horizontal="center", vertical="center")
    title.fill = _navy_fill()
    ws.row_dimensions[1].height = 26

    ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=n_cols)
    sub = ws.cell(row=2, column=1)
    sub.value = f"As of {date.today().strftime('%d %b %Y')}"
    sub.font = Font(name="Calibri", size=10, italic=True, color="6B7280")
    sub.alignment = Alignment(horizontal="center")

    header_row = 3
    for ci, (_k, header, width) in enumerate(_PENDING_PR_COLUMNS, start=1):
        cell = ws.cell(row=header_row, column=ci, value=header)
        cell.font = Font(name="Calibri", size=11, bold=True, color=WHITE)
        cell.fill = _navy_fill()
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = header_border
        ws.column_dimensions[get_column_letter(ci)].width = width
    ws.row_dimensions[header_row].height = 32

    for ri, row in enumerate(rows, start=header_row + 1):
        for ci, (key, _h, _w) in enumerate(_PENDING_PR_COLUMNS, start=1):
            cell = ws.cell(row=ri, column=ci)
            cell.border = all_borders
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            v = row.get(key, "")
            if key in _PENDING_PR_AMOUNT_KEYS:
                cell.value = float(v or 0)
                cell.number_format = INR_FMT
                cell.alignment = Alignment(vertical="center", horizontal="right")
            elif key == "pending_entry_count":
                cell.value = int(v or 0)
                cell.alignment = Alignment(vertical="center", horizontal="center")
            else:
                cell.value = v

    # Totals row — sum the four money columns.
    last_data_row = header_row + len(rows)
    totals_row = last_data_row + 1
    for ci, (key, _h, _w) in enumerate(_PENDING_PR_COLUMNS, start=1):
        cell = ws.cell(row=totals_row, column=ci)
        cell.font = Font(bold=True)
        cell.fill = _color_fill(LIGHT_GRAY)
        cell.border = header_border
        if ci == 1:
            cell.value = "TOTAL"
        elif key in _PENDING_PR_AMOUNT_KEYS:
            col_l = get_column_letter(ci)
            cell.value = f"=SUM({col_l}{header_row + 1}:{col_l}{last_data_row})"
            cell.number_format = INR_FMT
            cell.alignment = Alignment(horizontal="right")
        elif key == "pending_entry_count":
            col_l = get_column_letter(ci)
            cell.value = f"=SUM({col_l}{header_row + 1}:{col_l}{last_data_row})"
            cell.alignment = Alignment(horizontal="center")

    ws.freeze_panes = ws.cell(row=header_row + 1, column=4)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


async def build_pr_workbook_xlsx(project_id: str, pr_no: int) -> bytes | None:
    """Generate the .xlsx for a single Payment Requisition (in-memory bytes).

    Mirrors `generate_daily_sheet` but groups by `payment_req_no` instead
    of `entry_date`. Uses each entry's own `entry_date` for the header
    block (showing the most recent stamped date). Returns None if no
    entries with that PR# exist.
    """
    async with AsyncSessionLocal() as db:
        project = (await db.execute(
            select(Project).where(Project.id == project_id)
        )).scalar_one_or_none()
        if not project:
            return None
        entries = (await db.execute(
            select(Entry)
            .where(Entry.project_id == project_id)
            .where(Entry.payment_req_no == pr_no)
            .where(Entry.deleted_at.is_(None))
            .order_by(Entry.entry_number)
        )).scalars().all()
        if not entries:
            return None

        # Documents map (same fan-out as daily-sheet path).
        doc_map: dict[str, dict[str, tuple[str, str]]] = {}
        entry_ids = [e.id for e in entries]
        if entry_ids:
            docs = (await db.execute(
                select(Document)
                .where(Document.entry_id.in_(entry_ids))
                .order_by(Document.uploaded_at)
            )).scalars().all()
            for doc in docs:
                url = ""
                try:
                    from app.config import settings
                    if settings.S3_BUCKET_NAME and settings.AWS_ACCESS_KEY_ID:
                        from app.services.s3_service import get_presigned_url
                        url = get_presigned_url(doc.s3_key, expires_in=604800)
                except Exception:
                    pass
                dtype = doc.doc_type.value if doc.doc_type else DocumentType.OTHER.value
                doc_map.setdefault(doc.entry_id, {})[dtype] = (doc.file_name, url)

        # Use the most recent entry_date among this PR's entries for the
        # header. Most PRs are same-day but the entry-date column inside
        # the body shows each row's date individually.
        header_date = max((e.entry_date for e in entries), default=date.today())
        return _build_workbook(project, list(entries), header_date, doc_map)


async def generate_daily_sheet(project_id: str, sheet_date: date) -> str | None:
    async with AsyncSessionLocal() as db:
        try:
            project_result = await db.execute(select(Project).where(Project.id == project_id))
            project = project_result.scalar_one_or_none()
            if not project:
                return None

            entries_result = await db.execute(
                select(Entry)
                .where(Entry.project_id == project_id)
                .where(Entry.entry_date == sheet_date)
                .where(Entry.deleted_at.is_(None))
                .order_by(Entry.entry_number)
            )
            entries = entries_result.scalars().all()

            # Fetch all documents for these entries in one query
            entry_ids = [e.id for e in entries]
            doc_map: dict[str, dict[str, tuple[str, str]]] = {}
            if entry_ids:
                docs_result = await db.execute(
                    select(Document)
                    .where(Document.entry_id.in_(entry_ids))
                    .order_by(Document.uploaded_at)
                )
                docs = docs_result.scalars().all()
                for doc in docs:
                    url = ""
                    try:
                        from app.config import settings
                        if settings.S3_BUCKET_NAME and settings.AWS_ACCESS_KEY_ID:
                            from app.services.s3_service import get_presigned_url
                            # 7-day expiry so links stay valid in distributed sheets
                            url = get_presigned_url(doc.s3_key, expires_in=604800)
                    except Exception:
                        pass
                    dtype = doc.doc_type.value if doc.doc_type else DocumentType.OTHER.value
                    doc_map.setdefault(doc.entry_id, {})[dtype] = (doc.file_name, url)

            xlsx_bytes = _build_workbook(project, entries, sheet_date, doc_map)
            date_str = sheet_date.strftime("%Y-%m-%d")

            # Always save locally
            path = local_sheet_path(project_id, date_str)
            path.write_bytes(xlsx_bytes)

            # Try S3 if configured (non-blocking)
            try:
                from app.config import settings
                if settings.S3_BUCKET_NAME and settings.AWS_ACCESS_KEY_ID:
                    from app.services.s3_service import upload_file, build_sheet_key
                    key = build_sheet_key(project_id, date_str)
                    upload_file(xlsx_bytes, key, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            except Exception:
                pass  # S3 not configured — local file is enough

            return str(path)
        except Exception as e:
            print(f"Excel generation failed for {project_id} {sheet_date}: {e}")
            return None


# ──────────────────────────────────────────────────────────────────────────
# Total Movie Budget export (on-demand, in-memory)
# ──────────────────────────────────────────────────────────────────────────

# (key, header, width). Mirrors the columns shown in MovieBudgetPage.
_BUDGET_COLUMNS = [
    ("head_of_expense",      "Head of Expense",   24),
    ("sub_head_of_expense",  "Sub Head",          22),
    ("particular_name",      "Particular",        24),
    ("budgeted_amount",      "Budgeted / Contract", 18),
    ("paid_amount",          "Paid",              14),
    ("balance",              "Balance",           14),
    ("vendor_name",          "Vendor / Party",    22),
    ("pan_number",           "PAN",               16),
    ("gst_number",           "GST No.",           18),
    ("bank_account_name",    "Beneficiary",       20),
    ("bank_account_number",  "Account No.",       18),
    ("ifsc_code",            "IFSC",              14),
    ("description",          "Description / Notes", 30),
]
_BUDGET_AMOUNT_KEYS = {"budgeted_amount", "paid_amount", "balance"}


def build_total_movie_budget_xlsx(
    project: Project,
    lines: list,
    paid_map: dict[str, Decimal],
) -> bytes:
    """Render the Total Movie Budget as an xlsx (in-memory, returns bytes).

    `lines` are BudgetLine ORM rows; `paid_map` maps budget_line_id → Σ paid.
    Extra columns from `project.extra_columns` (target=budget_lines) are
    appended after the built-in columns. Formula columns get their raw
    formula text (Excel evaluates `=I*0.18`-style refs natively when col
    letters match the sheet layout).
    """
    extras = [c for c in (project.extra_columns or []) if c.get("target") == "budget_lines"]
    columns: list[tuple[str, str, int, str | None]] = [
        (k, h, w, None) for k, h, w in _BUDGET_COLUMNS
    ]
    for c in extras:
        columns.append((
            f"extra:{c['key']}",
            c.get("label") or c["key"],
            16,
            c.get("formula") if c.get("kind") == "formula" else None,
        ))

    wb = Workbook()
    ws = wb.active
    ws.title = (project.code or "Budget")[:31]

    # Project header banner
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(columns))
    title = ws.cell(row=1, column=1)
    title.value = f"{project.name or ''}  ·  {project.code or ''}".strip(" ·")
    title.font = Font(name="Calibri", size=14, bold=True, color=WHITE)
    title.alignment = Alignment(horizontal="center", vertical="center")
    title.fill = _navy_fill()
    ws.row_dimensions[1].height = 26

    if project.production_house_name:
        ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=len(columns))
        sub = ws.cell(row=2, column=1)
        sub.value = project.production_house_name
        sub.font = Font(name="Calibri", size=10, italic=True, color="6B7280")
        sub.alignment = Alignment(horizontal="center")

    header_row = 3
    for ci, (_, header, width, _f) in enumerate(columns, start=1):
        cell = ws.cell(row=header_row, column=ci, value=header)
        cell.font = Font(name="Calibri", size=11, bold=True, color=WHITE)
        cell.fill = _navy_fill()
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = header_border
        ws.column_dimensions[get_column_letter(ci)].width = width
    ws.row_dimensions[header_row].height = 36

    # Data rows
    for ri, line in enumerate(lines, start=header_row + 1):
        paid = paid_map.get(line.id, Decimal(0))
        balance = (line.budgeted_amount or Decimal(0)) - paid
        row_values = {
            "head_of_expense": line.head_of_expense,
            "sub_head_of_expense": line.sub_head_of_expense,
            "particular_name": line.particular_name,
            "budgeted_amount": float(line.budgeted_amount or 0),
            "paid_amount": float(paid),
            "balance": float(balance),
            "vendor_name": line.vendor_name or "",
            "pan_number": line.pan_number or "",
            "gst_number": line.gst_number or "",
            "bank_account_name": line.bank_account_name or "",
            "bank_account_number": line.bank_account_number or "",
            "ifsc_code": line.ifsc_code or "",
            "description": line.description or "",
        }
        for ci, (key, _h, _w, formula) in enumerate(columns, start=1):
            cell = ws.cell(row=ri, column=ci)
            cell.border = all_borders
            cell.alignment = Alignment(vertical="center", wrap_text=True)
            if key.startswith("extra:"):
                k = key[len("extra:"):]
                if formula:
                    # Strip leading '=' if present; openpyxl wants a leading '='.
                    f = formula.strip()
                    if not f.startswith("="):
                        f = "=" + f
                    # Re-write bare letters to absolute refs for this row
                    # (e.g. "=I*18%" → "=I{ri}*18%"). We only rewrite ASCII
                    # uppercase letter runs that aren't followed by a digit.
                    rewritten = _rewrite_bare_refs(f, ri)
                    cell.value = rewritten
                else:
                    v = (line.extra or {}).get(k) if line.extra else None
                    cell.value = v if v is not None else ""
            else:
                v = row_values.get(key, "")
                cell.value = v
                if key in _BUDGET_AMOUNT_KEYS:
                    cell.number_format = INR_FMT
                    cell.alignment = Alignment(vertical="center", horizontal="right")

    # Totals row
    last_data_row = header_row + len(lines)
    totals_row = last_data_row + 1 if lines else header_row + 1
    for ci, (key, _h, _w, _f) in enumerate(columns, start=1):
        cell = ws.cell(row=totals_row, column=ci)
        cell.font = Font(bold=True)
        cell.fill = _color_fill(LIGHT_GRAY)
        cell.border = header_border
        if ci == 1:
            cell.value = "TOTAL"
        elif key in _BUDGET_AMOUNT_KEYS and lines:
            col_l = get_column_letter(ci)
            cell.value = f"=SUM({col_l}{header_row + 1}:{col_l}{last_data_row})"
            cell.number_format = INR_FMT
            cell.alignment = Alignment(horizontal="right")

    ws.freeze_panes = ws.cell(row=header_row + 1, column=4)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _rewrite_bare_refs(formula: str, row: int) -> str:
    """For column formulas like `=I*18%`, attach the current row number to
    bare column letters so Excel evaluates against the same row's data.
    A letter run followed by digits (e.g. `A12`) is left alone.
    """
    import re
    def repl(m: "re.Match[str]") -> str:
        run = m.group(0)
        # If the original char immediately after the run is a digit it would
        # have been part of a normal ref — our regex excludes that case.
        return f"{run}{row}"
    # Match runs of A–Z that are NOT followed by 0–9 (i.e. bare letters).
    return re.sub(r"[A-Z]+(?![A-Z0-9])", repl, formula)


# ─────────────────────────────────────────────────────────────────────────
# Movie Budget workbook xlsx — Phase 3
# ─────────────────────────────────────────────────────────────────────────

# color_class → openpyxl fill (matches the frontend ROW_COLOR_BG palette).
MOVIE_BUDGET_COLOR_FILLS = {
    "yellow": "FFE599",   # GROUP_HEADER (yellow)
    "salmon": "F4CCCC",   # GROUP_HEADER (salmon / ATL)
    "green":  "D9EAD3",   # TOTAL row
    "blue":   "BDD7EE",   # HEADER strip
    "gray":   "EEEEEE",
}

MOVIE_BUDGET_HEADER_FILL = "BDD7EE"
MOVIE_BUDGET_NUMERIC_COLUMNS = {
    "no_of_units", "qty_per_units", "rate", "amount", "group_wise_total",
}


def _mb_value_for_col(row, col_key: str):
    """Pull the value for a given column key off a MovieBudgetRow.

    monthly_* and custom_* keys live in `custom_fields`; everything else is
    a plain attribute on the row.
    """
    if col_key.startswith("monthly_") or col_key.startswith("custom_"):
        return (row.custom_fields or {}).get(col_key)
    return getattr(row, col_key, None)


def build_movie_budget_workbook_xlsx(project, workbook) -> bytes:
    """Write a Movie Budget workbook as a multi-tab .xlsx and return bytes.

    Layout: one Worksheet per visible tab. Within each sheet:
      - Title row (merged across visible columns).
      - One header row per section (display name + ACCT# block) for tabs
        that have multiple sections.
      - Column header row.
      - Data rows, in row_order.

    GROUP_HEADER and TOTAL rows get coloured fills + bold. Computed
    columns write their cached numeric value rather than emitting a live
    Excel formula (keeps the file self-contained).
    """
    wb = Workbook()
    wb.remove(wb.active)

    for tab in workbook.tabs:
        # Use display_name for the sheet title (max 31 chars per Excel rules).
        title = tab.display_name[:31] or tab.tab_key[:31]
        ws = wb.create_sheet(title=title)

        # Determine widest column set across all sections in this tab.
        all_cols: list[dict] = []
        seen_keys: set[str] = set()
        for s in tab.sections:
            for c in (s.column_config or []):
                if c.get("visible") is False:
                    continue
                if c["key"] in seen_keys:
                    continue
                seen_keys.add(c["key"])
                all_cols.append(c)
        if not all_cols:
            continue

        # Title row (merged).
        ws.cell(row=1, column=1, value=f"{project.code or ''} — {project.name or ''}").font = Font(bold=True, size=12)
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(all_cols))

        current_row = 3
        for section_idx, section in enumerate(tab.sections):
            section_cols = [c for c in (section.column_config or []) if c.get("visible") is not False]
            if not section_cols:
                continue

            # Section title (only when there's more than one section in the tab).
            if len(tab.sections) > 1:
                cell = ws.cell(row=current_row, column=1, value=section.display_name)
                cell.font = Font(bold=True, size=11)
                cell.fill = _color_fill(MOVIE_BUDGET_HEADER_FILL)
                ws.merge_cells(
                    start_row=current_row, start_column=1,
                    end_row=current_row, end_column=len(section_cols),
                )
                current_row += 1

            # Column header row.
            for ci, col in enumerate(section_cols, start=1):
                c = ws.cell(row=current_row, column=ci, value=col["label"])
                c.font = Font(bold=True)
                c.fill = _color_fill(MOVIE_BUDGET_HEADER_FILL)
                c.alignment = Alignment(horizontal="center", vertical="center")
                c.border = all_borders
            current_row += 1

            # Data rows.
            for row in sorted(section.rows, key=lambda r: r.row_order):
                is_group = row.row_type.value == "GROUP_HEADER"
                is_total = row.row_type.value == "TOTAL"
                is_header = row.row_type.value == "HEADER"
                is_spacer = row.row_type.value == "SPACER"
                if is_spacer:
                    current_row += 1
                    continue

                fill_hex = MOVIE_BUDGET_COLOR_FILLS.get(row.color_class or "") if row.color_class else None
                if is_total and not fill_hex:
                    fill_hex = MOVIE_BUDGET_COLOR_FILLS["green"]
                if is_header and not fill_hex:
                    fill_hex = MOVIE_BUDGET_HEADER_FILL

                for ci, col in enumerate(section_cols, start=1):
                    key = col["key"]
                    val = _mb_value_for_col(row, key)
                    # Numeric coercion for amount/numeric fields.
                    if val is not None and key in MOVIE_BUDGET_NUMERIC_COLUMNS:
                        try:
                            val = float(val)
                        except (TypeError, ValueError):
                            val = None
                    cell = ws.cell(row=current_row, column=ci, value=val)
                    cell.border = all_borders
                    if key in MOVIE_BUDGET_NUMERIC_COLUMNS:
                        cell.number_format = INR_FMT
                        cell.alignment = Alignment(horizontal="right")
                    if is_group or is_total or is_header:
                        cell.font = Font(bold=True)
                    if fill_hex:
                        cell.fill = _color_fill(fill_hex)

                current_row += 1

            # Spacer between sections.
            current_row += 1

        # Column widths from column_config (fall back to 18).
        for ci, col in enumerate(all_cols, start=1):
            w = col.get("width") or 18
            ws.column_dimensions[get_column_letter(ci)].width = min(60, max(8, int(w / 7)))

        # Freeze first column + the column header row (which sits at row 3 when
        # there's a single section, lower otherwise — use cell B4 as a sane default).
        ws.freeze_panes = "B4"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ─────────────────────────────────────────────────────────────────────────
# Movie Budget xlsx import — Phase 3
# ─────────────────────────────────────────────────────────────────────────

def parse_movie_budget_section_xlsx(file_bytes: bytes, section) -> dict:
    """Parse an uploaded Movie Budget section .xlsx and return a diff vs
    the given section. Doesn't write anything — caller decides commit.

    Match strategy: by `acct_number` (first column or matching column).
    Locked rows are appended to `skipped` (their structural fields can't
    change via import). New rows are inserted into the nearest group by
    numeric prefix (`1240` → group `1200`).
    """
    from openpyxl import load_workbook
    wb = load_workbook(filename=io.BytesIO(file_bytes), data_only=True)
    ws = wb.active

    # Build acct_number → row map of the *current* section.
    live_rows = [r for r in section.rows if r.deleted_at is None]
    by_acct = {(r.acct_number or "").strip(): r for r in live_rows if r.acct_number}
    # Group lookup by acct prefix for inserts.
    group_by_acct: dict[str, str] = {}  # acct → group_id (GROUP_HEADER.id)
    for r in live_rows:
        if r.row_type.value == "GROUP_HEADER" and r.acct_number:
            group_by_acct[r.acct_number.strip()] = r.id

    # Column header row detection — find the first row with at least one cell
    # that matches a column_config label.
    col_labels = [c["label"] for c in (section.column_config or []) if c.get("visible") is not False]
    label_to_key = {c["label"]: c["key"] for c in (section.column_config or [])}
    header_row_idx = None
    col_map: dict[int, str] = {}  # 1-based excel column index → row attribute key

    for r_idx in range(1, min(ws.max_row, 15) + 1):
        matches = 0
        local_map: dict[int, str] = {}
        for c_idx in range(1, ws.max_column + 1):
            val = ws.cell(row=r_idx, column=c_idx).value
            if isinstance(val, str) and val in label_to_key:
                local_map[c_idx] = label_to_key[val]
                matches += 1
        if matches >= max(2, len(col_labels) // 3):
            header_row_idx = r_idx
            col_map = local_map
            break

    if header_row_idx is None:
        return {"updated": [], "inserted": [], "skipped": [],
                "error": "Could not locate column header row in upload."}

    # Walk data rows.
    updated: list[dict] = []
    inserted: list[dict] = []
    skipped: list[dict] = []

    for r_idx in range(header_row_idx + 1, ws.max_row + 1):
        row_values: dict[str, object] = {}
        for c_idx, key in col_map.items():
            v = ws.cell(row=r_idx, column=c_idx).value
            row_values[key] = v
        acct = (row_values.get("acct_number") or "")
        acct = str(acct).strip() if acct is not None else ""
        if not acct:
            # Blank rows / pure header rows in the upload.
            continue

        if acct in by_acct:
            existing = by_acct[acct]
            if existing.is_locked:
                skipped.append({"acct": acct, "reason": "locked", "row_id": existing.id})
                continue
            # Editable diff.
            diff: dict[str, object] = {"id": existing.id, "acct_number": acct}
            for k in ("description", "unit", "no_of_units", "qty_per_units",
                      "rate", "remarks"):
                if k in row_values:
                    diff[k] = row_values[k]
            updated.append(diff)
        else:
            # Infer group from acct prefix (1240 → 1200, 510 → 500, etc.).
            group_id: str | None = None
            if acct.isdigit():
                ln = len(acct)
                # Try prefixes from longest to shortest stripping trailing chars.
                for trunc in range(ln - 1, 0, -1):
                    candidate = acct[:trunc].ljust(ln, "0")
                    if candidate in group_by_acct:
                        group_id = group_by_acct[candidate]
                        break
            inserted.append({
                "acct_number": acct,
                "description": row_values.get("description"),
                "unit": row_values.get("unit"),
                "no_of_units": row_values.get("no_of_units"),
                "qty_per_units": row_values.get("qty_per_units"),
                "rate": row_values.get("rate"),
                "remarks": row_values.get("remarks"),
                "group_id": group_id,
            })

    return {"updated": updated, "inserted": inserted, "skipped": skipped}


# ─────────────────────────────────────────────────────────────────────────
# Total Movie Budget — .xlsx import
# ─────────────────────────────────────────────────────────────────────────

# Map xlsx column headers (case-insensitive) → BudgetLine field. Aligned to
# the export columns in build_total_movie_budget_xlsx so a round-trip
# (export → edit → import) just works. User-extra columns are matched by
# their stored label and routed into row.extra at apply-time by the router.
_BUDGET_LINE_HEADER_MAP: dict[str, str] = {
    "head of expense":   "head_of_expense",
    "sub head of expense": "sub_head_of_expense",
    "particular":        "particular_name",
    "particulars":       "particular_name",
    "location":          "location",
    "unit":              "unit",
    "no of units":       "no_of_units",
    "qty per units":     "qty_per_units",
    "qty/units":         "qty_per_units",
    "rate":              "rate",
    "amount":            "budgeted_amount",
    "budgeted":          "budgeted_amount",
    "budgeted amount":   "budgeted_amount",
    "vendor / party":    "vendor_name",
    "vendor":            "vendor_name",
    "vendor name":       "vendor_name",
    "pan":               "pan_number",
    "pan no":            "pan_number",
    "pan number":        "pan_number",
    "gst":               "gst_number",
    "gst no":            "gst_number",
    "gst number":        "gst_number",
    "beneficiary":       "bank_account_name",
    "account":           "bank_account_number",
    "account no":        "bank_account_number",
    "account number":    "bank_account_number",
    "ifsc":              "ifsc_code",
    "description":       "description",
    "notes":             "description",
    "remarks":           "description",
}


def parse_budget_lines_xlsx(file_bytes: bytes, existing_lines: list) -> dict:
    """Parse an uploaded Total Movie Budget .xlsx and diff vs the project.

    Match strategy: (head_of_expense, sub_head_of_expense, particular_name)
    triplet. Rows missing any of the three are skipped. Returns the same
    `{updated, inserted, skipped}` shape as
    `parse_movie_budget_section_xlsx` so the frontend can reuse the existing
    `ImportPreviewDialog`.
    """
    from openpyxl import load_workbook
    wb = load_workbook(filename=io.BytesIO(file_bytes), data_only=True)
    ws = wb.active

    # Index existing lines by their triplet key (lowercased, trimmed).
    def _norm(v) -> str:
        return ("" if v is None else str(v)).strip().lower()
    by_triplet = {
        (_norm(l.head_of_expense), _norm(l.sub_head_of_expense), _norm(l.particular_name)): l
        for l in existing_lines
    }

    # Find header row (first row with at least 3 known column labels).
    header_row_idx: int | None = None
    col_map: dict[int, str] = {}  # 1-based excel col → BudgetLine field
    extra_label_map: dict[int, str] = {}  # 1-based excel col → user-extra label

    for r_idx in range(1, min(ws.max_row, 15) + 1):
        local_map: dict[int, str] = {}
        local_extra: dict[int, str] = {}
        for c_idx in range(1, ws.max_column + 1):
            val = ws.cell(row=r_idx, column=c_idx).value
            if not isinstance(val, str):
                continue
            key = val.strip().lower()
            if key in _BUDGET_LINE_HEADER_MAP:
                local_map[c_idx] = _BUDGET_LINE_HEADER_MAP[key]
            elif val.strip() and val.strip() not in ("Paid", "Balance", "Entries"):
                local_extra[c_idx] = val.strip()
        if len(local_map) >= 3 and "head_of_expense" in local_map.values():
            header_row_idx = r_idx
            col_map = local_map
            extra_label_map = local_extra
            break

    if header_row_idx is None:
        return {"updated": [], "inserted": [], "skipped": [],
                "error": "Could not locate column header row in upload."}

    updated: list[dict] = []
    inserted: list[dict] = []
    skipped: list[dict] = []

    for r_idx in range(header_row_idx + 1, ws.max_row + 1):
        row_values: dict[str, object] = {}
        extras: dict[str, object] = {}
        for c_idx, field in col_map.items():
            v = ws.cell(row=r_idx, column=c_idx).value
            if v is None:
                continue
            row_values[field] = v
        for c_idx, label in extra_label_map.items():
            v = ws.cell(row=r_idx, column=c_idx).value
            if v is not None:
                extras[label] = v

        head = _norm(row_values.get("head_of_expense"))
        sub = _norm(row_values.get("sub_head_of_expense"))
        part = _norm(row_values.get("particular_name"))
        if not head or not sub or not part:
            # Header / total / blank rows. Quietly skipped.
            continue

        key = (head, sub, part)
        if key in by_triplet:
            existing = by_triplet[key]
            diff: dict[str, object] = {"id": existing.id}
            for f in ("vendor_name", "description", "pan_number", "gst_number",
                      "bank_account_name", "bank_account_number", "ifsc_code",
                      "unit", "no_of_units", "qty_per_units", "rate",
                      "budgeted_amount"):
                if f in row_values:
                    diff[f] = row_values[f]
            if extras:
                diff["extra"] = extras
            # Also surface the triplet so the preview UI can label the row.
            diff["acct_number"] = str(row_values.get("head_of_expense") or "")
            diff["description"] = str(row_values.get("particular_name") or "")
            updated.append(diff)
        else:
            ins: dict[str, object] = {
                "head_of_expense": row_values.get("head_of_expense"),
                "sub_head_of_expense": row_values.get("sub_head_of_expense"),
                "particular_name": row_values.get("particular_name"),
                "vendor_name": row_values.get("vendor_name") or "",
                "description": row_values.get("description") or "",
                "pan_number": row_values.get("pan_number") or "",
                "gst_number": row_values.get("gst_number") or "",
                "bank_account_name": row_values.get("bank_account_name") or "",
                "bank_account_number": row_values.get("bank_account_number") or "",
                "ifsc_code": row_values.get("ifsc_code") or "",
                "unit": row_values.get("unit"),
                "no_of_units": row_values.get("no_of_units"),
                "qty_per_units": row_values.get("qty_per_units"),
                "rate": row_values.get("rate"),
                "budgeted_amount": row_values.get("budgeted_amount") or 0,
                "extra": extras,
            }
            # Preview UI labels.
            ins["acct_number"] = str(row_values.get("head_of_expense") or "")
            inserted.append(ins)

    return {"updated": updated, "inserted": inserted, "skipped": skipped}


# ─────────────────────────────────────────────────────────────────────────
# Daily Budget — workbook xlsx export (Phase C)
# ─────────────────────────────────────────────────────────────────────────

DAILY_BUDGET_HEADER_FILL = "1A2B4A"     # dark navy
DAILY_BUDGET_HEADER_FONT = "FFFFFF"
DAILY_BUDGET_BAND_FILL   = "EAF1FB"     # light blue alternating
DAILY_BUDGET_SECTION_FILL = "D0D0D0"    # gray for section headers
DAILY_BUDGET_TOTAL_FILL   = "A9C4E0"    # blue for TOTAL rows
DAILY_BUDGET_AMOUNT_FILL  = "FFE599"    # yellow highlight for Total Amount


def _safe_sheet_name(name: str, used: set[str]) -> str:
    # Excel: 31 chars, no \/?*[]:
    cleaned = "".join(c if c not in "\\/?*[]:" else "-" for c in name)[:31]
    final = cleaned or "Sheet"
    i = 2
    while final in used:
        suffix = f" ({i})"
        final = (cleaned[: 31 - len(suffix)]) + suffix
        i += 1
    used.add(final)
    return final


def build_schedule_index_xlsx(project, detail) -> bytes:
    """Single-sheet index export.

    One row per shoot day. Mirrors the Schedule Index UI: day #, date,
    day-name, location, call sheet, no of CS, cumulative CS, Total Spent
    (sourced from each day's daily-sheet grand total), remarks.
    Shoot Type column dropped — every day is treated as SHOOTING in the
    new UX.
    """
    wb = Workbook()
    ws = wb.active
    ws.title = _safe_sheet_name(
        f"{project.code or 'Schedule'} Index", set(),
    )

    # Title block.
    title = ws.cell(
        row=1, column=1,
        value=(
            f"{project.code or ''} — {project.name or ''} · "
            f"{detail.schedule.schedule_name}"
        ),
    )
    title.font = Font(bold=True, size=14)
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=9)

    headers = [
        ("Day", 8), ("Date", 14), ("Day Name", 12), ("Location", 30),
        ("Call Sheet", 16), ("No of CS", 10), ("Total CS", 10),
        ("Total Spent (₹)", 18), ("Remarks", 30),
    ]
    for ci, (label, width) in enumerate(headers, start=1):
        c = ws.cell(row=3, column=ci, value=label)
        c.font = Font(bold=True, color=DAILY_BUDGET_HEADER_FONT)
        c.fill = _color_fill(DAILY_BUDGET_HEADER_FILL)
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = all_borders
        ws.column_dimensions[get_column_letter(ci)].width = width

    for ri, d in enumerate(detail.days, start=4):
        row_fill = DAILY_BUDGET_BAND_FILL if (ri % 2 == 0) else None
        values = [
            d.day_number, str(d.shoot_date), d.day_of_week or "",
            d.location or "", d.call_sheet_time or "",
            float(d.no_of_call_sheets or 0),
            float(d.total_cs_cumulative or 0),
            float(d.actual_total or 0),
            d.remarks or "",
        ]
        for ci, v in enumerate(values, start=1):
            c = ws.cell(row=ri, column=ci, value=v)
            c.border = all_borders
            if ci == 8:  # Total Spent column
                c.number_format = INR_FMT
                c.alignment = Alignment(horizontal="right")
            if row_fill:
                c.fill = _color_fill(row_fill)
    ws.freeze_panes = "B4"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_estimated_budget_xlsx(
    project, schedule, estimated_out, *, days_count: int | None = None,
) -> bytes:
    """Single-sheet Estimated Budget export — paper-form layout.

    Mirrors the production-house "DAILY BUDGET SHEET" format the user is
    used to, adapted for per-schedule context: PROJECT NAME / SCHEDULE NO
    / LOCATION header block + yellow GRAND TOTAL chip, then the 8-column
    body (S.NO | DESCRIPTION | NO'S | CALL SHEETS | CALL SHEET AMOUNT |
    ESTIMATED TOTAL | GIVEN | REMAINING).

    Per-day fields (DAY:N, SHOOT START TIME, PACK UP TIME) are skipped —
    they're meaningless at the schedule level.
    """
    from datetime import date as _date

    wb = Workbook()
    ws = wb.active
    ws.title = _safe_sheet_name("Estimated Budget", set())

    # ── Column widths (set before content so wraps look right) ───────────
    widths = [6, 42, 8, 12, 18, 18, 16, 16]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w

    # ── Row 1: title band — "ESTIMATED BUDGET" centred, navy fill ────────
    title = ws.cell(row=1, column=1, value="ESTIMATED BUDGET")
    title.font = Font(bold=True, size=14, color=DAILY_BUDGET_HEADER_FONT)
    title.alignment = Alignment(horizontal="center", vertical="center")
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=8)
    for ci in range(1, 9):
        ws.cell(row=1, column=1).fill = _color_fill(DAILY_BUDGET_HEADER_FILL)
        ws.cell(row=1, column=ci).fill = _color_fill(DAILY_BUDGET_HEADER_FILL)
        ws.cell(row=1, column=ci).border = header_border
    ws.row_dimensions[1].height = 24

    # ── Header block rows 2-4: paper-form fields ─────────────────────────
    def _label_value(row: int, lcol: int, label: str, vcol_start: int, vcol_end: int, value):
        lc = ws.cell(row=row, column=lcol, value=label)
        lc.font = Font(bold=True)
        lc.alignment = Alignment(horizontal="left", vertical="center")
        lc.border = all_borders
        vc = ws.cell(row=row, column=vcol_start, value=value)
        vc.alignment = Alignment(horizontal="left", vertical="center")
        vc.border = all_borders
        if vcol_end > vcol_start:
            ws.merge_cells(
                start_row=row, start_column=vcol_start,
                end_row=row, end_column=vcol_end,
            )
            for ci in range(vcol_start, vcol_end + 1):
                ws.cell(row=row, column=ci).border = all_borders

    # Row 2: PROJECT NAME (col A) — value B:E; DATE (F) — value G:H
    _label_value(2, 1, "PROJECT NAME:", 2, 5, project.name or "")
    _label_value(2, 6, "DATE:", 7, 8, _date.today().strftime("%d-%m-%Y"))

    # Row 3: SCHEDULE NO (col A) — value B:E; TOTAL DAYS (F) — value G:H
    _label_value(3, 1, "SCHEDULE NO:", 2, 5, schedule.schedule_name or "")
    days_txt = "" if days_count is None else str(days_count)
    _label_value(3, 6, "TOTAL DAYS:", 7, 8, days_txt)

    # Row 4: LOCATION (A) — value B:E; GRAND TOTAL (F) — yellow chip G:H
    # Per-schedule location wins over the project's production house name —
    # that's the user-entered field on the Estimated Budget toolbar.
    location_val = ""
    if getattr(schedule, "location", None):
        location_val = schedule.location
    elif getattr(project, "production_house_name", None):
        location_val = project.production_house_name
    _label_value(4, 1, "LOCATION:", 2, 5, location_val)
    grand_label = ws.cell(row=4, column=6, value="GRAND TOTAL")
    grand_label.font = Font(bold=True)
    grand_label.alignment = Alignment(horizontal="center", vertical="center")
    grand_label.border = all_borders
    grand_chip = ws.cell(
        row=4, column=7, value=float(estimated_out.grand_estimated or 0),
    )
    grand_chip.number_format = INR_FMT
    grand_chip.font = Font(bold=True, size=12)
    grand_chip.alignment = Alignment(horizontal="right", vertical="center")
    grand_chip.fill = _color_fill(DAILY_BUDGET_AMOUNT_FILL)
    grand_chip.border = header_border
    ws.merge_cells(start_row=4, start_column=7, end_row=4, end_column=8)
    for ci in range(7, 9):
        ws.cell(row=4, column=ci).fill = _color_fill(DAILY_BUDGET_AMOUNT_FILL)
        ws.cell(row=4, column=ci).border = header_border
    ws.row_dimensions[4].height = 20

    # Row 5: small GIVEN / REMAINING strip (running totals so the printed
    # copy shows progress at a glance, separate from the per-row column).
    _label_value(5, 1, "GIVEN:", 2, 3,
        float(estimated_out.grand_given or 0))
    ws.cell(row=5, column=2).number_format = INR_FMT
    _label_value(5, 4, "REMAINING:", 5, 5,
        float(estimated_out.grand_remaining or 0))
    ws.cell(row=5, column=5).number_format = INR_FMT
    # Right-half of row 5 left blank for spacing; still bordered.
    for ci in range(6, 9):
        c = ws.cell(row=5, column=ci, value="")
        c.border = all_borders

    # ── Row 7: Column header band ─────────────────────────────────────────
    HEADER_ROW = 7
    body_headers = [
        "S.NO", "DESCRIPTION", "NO'S", "CALL SHEETS",
        "CALL SHEET AMOUNT", "ESTIMATED TOTAL", "GIVEN", "REMAINING",
    ]
    for ci, label in enumerate(body_headers, start=1):
        c = ws.cell(row=HEADER_ROW, column=ci, value=label)
        c.font = Font(bold=True, color=DAILY_BUDGET_HEADER_FONT)
        c.fill = _color_fill(DAILY_BUDGET_HEADER_FILL)
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = all_borders
    ws.row_dimensions[HEADER_ROW].height = 28

    # ── Body — section bands + rows (same logic as before) ────────────────
    current_row = HEADER_ROW + 1
    seen_sections: set[str] = set()
    rows = sorted(
        [r for r in estimated_out.rows if not r.is_hidden],
        key=lambda r: r.row_order,
    )
    for r in rows:
        if r.section_name not in seen_sections:
            seen_sections.add(r.section_name)
            sec_cell = ws.cell(row=current_row, column=1, value=r.section_name)
            sec_cell.font = Font(bold=True)
            sec_cell.fill = _color_fill(DAILY_BUDGET_SECTION_FILL)
            ws.merge_cells(
                start_row=current_row, start_column=1,
                end_row=current_row, end_column=8,
            )
            for ci in range(1, 9):
                ws.cell(row=current_row, column=ci).fill = _color_fill(
                    DAILY_BUDGET_SECTION_FILL,
                )
            current_row += 1

        rt = r.row_type.value if hasattr(r.row_type, "value") else str(r.row_type)
        if rt == "SPACER":
            current_row += 1
            continue

        ws.cell(row=current_row, column=1, value=r.s_no or "")
        desc_cell = ws.cell(row=current_row, column=2, value=r.description or "")
        ws.cell(row=current_row, column=3,
                value=float(r.nos) if r.nos is not None else None)
        ws.cell(row=current_row, column=4,
                value=float(r.call_sheets) if r.call_sheets is not None else None)
        csa = ws.cell(row=current_row, column=5,
                value=float(r.call_sheet_amount) if r.call_sheet_amount is not None else None)
        est = ws.cell(row=current_row, column=6,
                value=float(r.estimated_total or 0))
        given = ws.cell(row=current_row, column=7,
                value=float(r.given_total or 0))
        rem = ws.cell(row=current_row, column=8,
                value=float((r.estimated_total or 0) - (r.given_total or 0)))
        for c in (csa, est, given, rem):
            c.number_format = INR_FMT
        for ci in range(1, 9):
            c = ws.cell(row=current_row, column=ci)
            c.border = all_borders
            if rt == "SUB_HEADER":
                c.font = Font(bold=True)
                c.fill = _color_fill(DAILY_BUDGET_SECTION_FILL)
            elif rt == "TOTAL":
                c.font = Font(bold=True)
                c.fill = _color_fill(DAILY_BUDGET_TOTAL_FILL)
        if rt == "SUB_HEADER":
            desc_cell.alignment = Alignment(horizontal="left")
        current_row += 1

    # ── Grand-totals band ─────────────────────────────────────────────────
    current_row += 1
    ws.cell(row=current_row, column=2, value="GRAND TOTAL").font = Font(bold=True)
    grand_est = ws.cell(row=current_row, column=6,
        value=float(estimated_out.grand_estimated or 0))
    grand_given = ws.cell(row=current_row, column=7,
        value=float(estimated_out.grand_given or 0))
    grand_rem = ws.cell(row=current_row, column=8,
        value=float(estimated_out.grand_remaining or 0))
    for c in (grand_est, grand_given, grand_rem):
        c.number_format = INR_FMT
        c.font = Font(bold=True)
    for ci in range(1, 9):
        c = ws.cell(row=current_row, column=ci)
        c.fill = _color_fill(DAILY_BUDGET_TOTAL_FILL)
        c.border = header_border

    # Freeze the entire header block + S.NO / DESCRIPTION columns so the
    # column headers (row 7) stay visible while the user scrolls long
    # section lists, and so the row identifier columns stay anchored when
    # they scroll horizontally.
    ws.freeze_panes = "C8"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_daily_budget_workbook_xlsx(project, detail, sheets_by_day: dict) -> bytes:
    """Multi-tab Daily Budget workbook.

      Tab 1 — "Schedule" (every shoot day with allocated / actual / remaining)
      Tab 2+ — one per shoot day in DAILY BUDGET SHEET format
                (gray section bands, blue TOTAL rows, yellow Total Amount chip)

    Re-uses INR_FMT, _color_fill, border helpers already in this file.
    """
    wb = Workbook()
    wb.remove(wb.active)
    used_names: set[str] = set()

    # ── Tab 1 — Schedule ───────────────────────────────────────────────
    sched_ws = wb.create_sheet(_safe_sheet_name("Schedule", used_names))

    # Title block.
    sched_ws.cell(row=1, column=1, value=f"{project.code or ''} — {project.name or ''}").font = Font(bold=True, size=14)
    sched_ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=12)

    schedule_cols = [
        ("Day", 8), ("Date", 14), ("Day Name", 12), ("Location", 30),
        ("Call Sheet", 16), ("No of CS", 10), ("Total CS", 10),
        ("Type", 14), ("Budget (₹)", 18), ("Actual (₹)", 18),
        ("Remaining (₹)", 18), ("Remarks", 24),
    ]
    # Header row at row 3.
    for ci, (label, width) in enumerate(schedule_cols, start=1):
        cell = sched_ws.cell(row=3, column=ci, value=label)
        cell.font = Font(bold=True, color=DAILY_BUDGET_HEADER_FONT)
        cell.fill = _color_fill(DAILY_BUDGET_HEADER_FILL)
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = all_borders
        sched_ws.column_dimensions[get_column_letter(ci)].width = width

    # Data rows.
    for ri, d in enumerate(detail.days, start=4):
        row_fill_hex = DAILY_BUDGET_BAND_FILL if (ri % 2 == 0) else None
        values = [
            d.day_number,
            str(d.shoot_date),
            d.day_of_week or "",
            d.location or "",
            d.call_sheet_time or "",
            float(d.no_of_call_sheets or 0),
            float(d.total_cs_cumulative or 0),
            d.shoot_type.value if hasattr(d.shoot_type, "value") else str(d.shoot_type),
            float(d.allocated_budget) if d.allocated_budget is not None else None,
            float(d.actual_total or 0),
            float(d.remaining_budget) if d.remaining_budget is not None else None,
            d.remarks or "",
        ]
        for ci, v in enumerate(values, start=1):
            c = sched_ws.cell(row=ri, column=ci, value=v)
            c.border = all_borders
            if ci in (9, 10, 11):
                c.number_format = INR_FMT
                c.alignment = Alignment(horizontal="right")
            if row_fill_hex:
                c.fill = _color_fill(row_fill_hex)

    # Totals row.
    total_row = 4 + len(detail.days)
    sched_ws.cell(row=total_row, column=1, value="TOTAL").font = Font(bold=True)
    sched_ws.cell(row=total_row, column=9, value=float(detail.project_allocated_total or 0)).number_format = INR_FMT
    sched_ws.cell(row=total_row, column=10, value=float(detail.project_actual_total or 0)).number_format = INR_FMT
    sched_ws.cell(row=total_row, column=11, value=float(detail.project_remaining or 0)).number_format = INR_FMT
    for ci in range(1, 13):
        c = sched_ws.cell(row=total_row, column=ci)
        c.font = Font(bold=True)
        c.fill = _color_fill(DAILY_BUDGET_TOTAL_FILL)
        c.border = header_border
        if ci in (9, 10, 11):
            c.alignment = Alignment(horizontal="right")

    sched_ws.freeze_panes = "B4"

    # ── Per-day sheets ───────────────────────────────────────────────
    for d in detail.days:
        sheet = sheets_by_day.get(d.id)
        if sheet is None:
            continue
        day_label = (
            f"Day {d.day_number} - "
            + f"{d.shoot_date.strftime('%d %b') if hasattr(d.shoot_date, 'strftime') else str(d.shoot_date)}"
        )
        ws = wb.create_sheet(_safe_sheet_name(day_label, used_names))

        # Header block (top 6 rows).
        ws.cell(row=1, column=1, value="DAILY BUDGET SHEET").font = Font(bold=True, size=14)
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=6)
        ws.cell(row=1, column=1).alignment = Alignment(horizontal="center")
        ws.cell(row=1, column=1).fill = _color_fill(DAILY_BUDGET_HEADER_FILL)
        ws.cell(row=1, column=1).font = Font(bold=True, size=14, color=DAILY_BUDGET_HEADER_FONT)

        ws.cell(row=2, column=1, value="PROJECT").font = Font(bold=True)
        ws.cell(row=2, column=2, value=project.name)
        ws.cell(row=2, column=4, value="DATE").font = Font(bold=True)
        ws.cell(row=2, column=5, value=str(d.shoot_date))

        ws.cell(row=3, column=1, value="SCHEDULE").font = Font(bold=True)
        ws.cell(row=3, column=2, value=detail.schedule.schedule_name)
        ws.cell(row=3, column=4, value="START").font = Font(bold=True)
        ws.cell(row=3, column=5, value=str(sheet.shoot_start_time) if sheet.shoot_start_time else "")

        ws.cell(row=4, column=1, value="DAY").font = Font(bold=True)
        ws.cell(row=4, column=2, value=f"Day {d.day_number}")
        ws.cell(row=4, column=4, value="PACK UP").font = Font(bold=True)
        ws.cell(row=4, column=5, value=str(sheet.pack_up_time) if sheet.pack_up_time else "")

        ws.cell(row=5, column=1, value="LOCATION").font = Font(bold=True)
        ws.cell(row=5, column=2, value=d.location or "")

        # Total Amount chip (yellow).
        ws.cell(row=5, column=4, value="TOTAL AMOUNT").font = Font(bold=True)
        total_cell = ws.cell(row=5, column=5, value=float(d.actual_total or 0))
        total_cell.number_format = INR_FMT
        total_cell.fill = _color_fill(DAILY_BUDGET_AMOUNT_FILL)
        total_cell.font = Font(bold=True)

        # Column header row at row 7.
        header_row = 7
        body_cols = [
            ("S.No", 6), ("Description", 45), ("No's", 10),
            ("Call Sheets", 14), ("Call Sheet Amount", 20), ("Total Amount", 20),
        ]
        for ci, (label, width) in enumerate(body_cols, start=1):
            c = ws.cell(row=header_row, column=ci, value=label)
            c.font = Font(bold=True, color=DAILY_BUDGET_HEADER_FONT)
            c.fill = _color_fill(DAILY_BUDGET_HEADER_FILL)
            c.alignment = Alignment(horizontal="center")
            c.border = all_borders
            ws.column_dimensions[get_column_letter(ci)].width = width

        # Sections + rows.
        current_row = header_row + 1
        for section in sorted(sheet.sections, key=lambda s: s.section_order):
            # Section header band.
            sec_cell = ws.cell(row=current_row, column=1, value=section.section_name)
            sec_cell.font = Font(bold=True)
            sec_cell.fill = _color_fill(DAILY_BUDGET_SECTION_FILL)
            ws.merge_cells(start_row=current_row, start_column=1,
                           end_row=current_row, end_column=6)
            for ci in range(1, 7):
                ws.cell(row=current_row, column=ci).fill = _color_fill(DAILY_BUDGET_SECTION_FILL)
            current_row += 1

            for row in sorted(section.rows, key=lambda r: r.row_order):
                if row.deleted_at is not None:
                    continue
                is_total = row.row_type.value == "TOTAL"
                is_sub = row.row_type.value == "SUB_HEADER"
                is_spacer = row.row_type.value == "SPACER"
                if is_spacer:
                    current_row += 1
                    continue

                ws.cell(row=current_row, column=1, value=row.s_no if row.s_no else "")
                desc_cell = ws.cell(row=current_row, column=2, value=row.description or "")
                ws.cell(row=current_row, column=3,
                        value=float(row.nos) if row.nos is not None else None)
                ws.cell(row=current_row, column=4,
                        value=float(row.call_sheets) if row.call_sheets is not None else None)
                csa_cell = ws.cell(row=current_row, column=5,
                                   value=float(row.call_sheet_amount) if row.call_sheet_amount is not None else None)
                tot_cell = ws.cell(row=current_row, column=6,
                                   value=float(row.total_amount) if row.total_amount is not None else None)

                csa_cell.number_format = INR_FMT
                tot_cell.number_format = INR_FMT

                for ci in range(1, 7):
                    c = ws.cell(row=current_row, column=ci)
                    c.border = all_borders
                    if is_sub:
                        c.font = Font(bold=True)
                        c.fill = _color_fill(DAILY_BUDGET_SECTION_FILL)
                    if is_total:
                        c.font = Font(bold=True)
                        c.fill = _color_fill(DAILY_BUDGET_TOTAL_FILL)
                if is_sub:
                    desc_cell.alignment = Alignment(horizontal="left")
                current_row += 1

            # Spacer row between sections.
            current_row += 1

        # Grand total row.
        ws.cell(row=current_row, column=2, value="GRAND TOTAL").font = Font(bold=True)
        gt = ws.cell(row=current_row, column=6, value=float(d.actual_total or 0))
        gt.number_format = INR_FMT
        for ci in range(1, 7):
            c = ws.cell(row=current_row, column=ci)
            c.font = Font(bold=True)
            c.fill = _color_fill(DAILY_BUDGET_TOTAL_FILL)
            c.border = header_border

        # Freeze the top 7 rows + first 2 cols.
        ws.freeze_panes = "C8"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ── v4 Phase 5: PR sheet export ───────────────────────────────────────────


# Role → footer-block label, matching the production house's PR sheet titles.
PR_FOOTER_LABEL: dict[Role, str] = {
    Role.ACCOUNTANT:          "Prepared by\n\nAccountant",
    Role.AUDIT:               "Authorised by\n\nAudit",
    Role.EXECUTIVE_PRODUCER:  "Verified by\n\nExecutive Producer",
    Role.ACCOUNTS_TEAM:       "Verified by\n\nAccount's Team",
    Role.FINANCE_CONTROLLER:  "1st Approval\n\nFinance Controller",
    Role.CEO:                 "2nd Approval\n\nCEO",
    Role.PRODUCER:            "Final Approval\n\nChairman / Producer",
}

# Step status → trailing icon for the signature box.
_STEP_STATUS_TAG: dict[PRStepStatus, str] = {
    PRStepStatus.APPROVED: "✓ Approved",
    PRStepStatus.PENDING:  "Pending",
    PRStepStatus.RETURNED: "✗ Returned",
}


def build_pr_sheet_workbook_xlsx(
    pr: PaymentRequisition,
    project: Project,
    doc_map: dict[str, dict[str, tuple[str, str]]] | None = None,
) -> bytes:
    """Render a PR sheet as XLSX — header + 20-column line-item grid + signed
    chain footer. Matches the production house's paper format used pre-v4.

    Caller must eager-load `pr.line_items`, `pr.steps`, `pr.steps.approver`.
    The header pulls the actual `pr_no` and `raised_at` (not the project's
    next-pending PR like the daily sheet does), and the footer renders each
    chain step's actor name + timestamp + status, not blank signature lines.

    ADVANCE PRs render the authorized amount as a single header row in place
    of the 20-column grid (they have no vendor line items).
    """
    doc_map = doc_map or {}
    wb = Workbook()
    ws = wb.active
    ws.title = f"PR-{pr.pr_no}"

    # ── Header block (rows 1-5) — same band as the daily sheet ───────────
    raised_label = pr.raised_at.strftime("%d-%m-%Y") if pr.raised_at else "—"
    pr_type_label = "DAILY ADVANCE" if pr.pr_type == PRType.ADVANCE else "PAYMENT REQUISITION"
    header_rows = [
        (1, f"Company Name: {project.production_house_name or 'Sri Venkateshwara Creations Pvt Ltd'}"),
        (2, f"Movie Name : {project.code}"),
        (3, f"{pr_type_label} No - {pr.pr_no:03d}"),
        (4, f"Raised - {raised_label}"),
        (5, f"Prepared by: {(pr.prepared_by.name if pr.prepared_by else '—')}"),
    ]
    for row, text in header_rows:
        ws.merge_cells(f"A{row}:{LAST_COL}{row}")
        cell = ws[f"A{row}"]
        cell.value = text
        cell.font = Font(name="Calibri", bold=True, size=12 if row == 1 else 11, color="000000")
        cell.alignment = Alignment(horizontal="left", vertical="center")
        ws.row_dimensions[row].height = 20

    # ── ADVANCE PR: no line-item grid, just the authorized amount row ────
    if pr.pr_type == PRType.ADVANCE:
        ws.merge_cells(f"A7:{LAST_COL}7")
        amt_cell = ws["A7"]
        amt_cell.value = (
            f"Authorized advance: ₹{float(pr.advance_amount or 0):,.2f}    "
            f"Advance holder: {(pr.advance_holder.name if pr.advance_holder else '—')}"
        )
        amt_cell.font = Font(name="Calibri", bold=True, size=12, color="000000")
        amt_cell.alignment = Alignment(horizontal="center", vertical="center")
        amt_cell.fill = _color_fill(LIGHT_BLUE)
        amt_cell.border = all_borders
        ws.row_dimensions[7].height = 30
        if pr.note:
            ws.merge_cells(f"A9:{LAST_COL}9")
            note_cell = ws["A9"]
            note_cell.value = f"Note: {pr.note}"
            note_cell.font = Font(name="Calibri", italic=True, size=10, color="404040")
            note_cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            ws.row_dimensions[9].height = 40
        footer_row = 13
    else:
        # ── VENDOR_PAYMENT PR: 20-column grid ─────────────────────────────
        hfill = _color_fill(LIGHT_BLUE)
        hfont = Font(name="Calibri", bold=True, color="000000", size=11)
        halign = Alignment(horizontal="center", vertical="center", wrap_text=True)
        for key, col_name, col_width in COLUMNS:
            col_letter = COL_LETTER[key]
            cell = ws[f"{col_letter}7"]
            cell.value = col_name
            cell.fill = hfill
            cell.font = hfont
            cell.alignment = halign
            cell.border = all_borders
            ws.column_dimensions[col_letter].width = col_width
        ws.row_dimensions[7].height = 40
        ws.auto_filter.ref = f"A7:{LAST_COL}7"

        link_font = Font(name="Calibri", size=10, color="0563C1", underline="single")
        missing_font = Font(name="Calibri", size=10, color="AAAAAA")
        rfont = Font(name="Calibri", size=10, color="000000")
        row_idx = 8
        entries = list(pr.line_items or [])
        for sr, entry in enumerate(entries, start=1):
            edocs = doc_map.get(entry.id, {})
            values = {
                "sr_no": sr,
                "particular_name": entry.particular_name or "",
                "category": entry.head_of_expense or entry.category,
                "description": entry.description,
                "budget_allocated": float(entry.budget_allocated or 0),
                "total_bill_amount": float(entry.total_bill_amount),
                "advance_paid": float(entry.advance_paid or 0),
                "balance_amt_payable": float(entry.balance_amt_payable),
                "amount_to_be_paid": float(entry.amount_to_be_paid),
                "pending_amount": float(entry.pending_amount or 0),
                "cgst_amount": float(entry.cgst_amount or 0),
                "sgst_amount": float(entry.sgst_amount or 0),
                "igst_amount": float(entry.igst_amount or 0),
                "tds_amount": float(entry.tds_amount or 0),
                "net_payable": float(entry.net_payable),
                "bank_account_name": entry.bank_account_name,
                "bank_account_number": entry.bank_account_number,
                "ifsc_code": entry.ifsc_code,
                "pan_number": entry.pan_number,
                "gst_number": entry.gst_number,
                "remarks": entry.remarks or "",
            }
            for key, _, _ in COLUMNS:
                cell = ws[f"{COL_LETTER[key]}{row_idx}"]
                cell.border = all_borders
                if key in _DOC_COL_TO_TYPE:
                    doc = edocs.get(_DOC_COL_TO_TYPE[key])
                    if doc:
                        filename, url = doc
                        cell.value = filename
                        if url:
                            cell.hyperlink = url
                            cell.font = link_font
                        else:
                            cell.font = rfont
                    else:
                        cell.value = ""
                        cell.font = missing_font
                    cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
                    continue
                cell.value = values[key]
                cell.font = rfont
                if key in AMOUNT_KEYS:
                    cell.number_format = INR_FMT
                    cell.alignment = Alignment(horizontal="right", vertical="center")
                elif key == "sr_no":
                    cell.alignment = Alignment(horizontal="center", vertical="center")
                else:
                    cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
            ws.row_dimensions[row_idx].height = 24
            row_idx += 1

        # Totals row.
        medium_top = Border(top=medium, bottom=thin, left=thin, right=thin)
        tfont = Font(name="Calibri", bold=True, color="000000", size=11)
        label_cell = ws[f"{COL_LETTER['ifsc_code']}{row_idx}"]
        label_cell.value = "Total"
        label_cell.font = tfont
        label_cell.border = medium_top
        label_cell.alignment = Alignment(horizontal="right", vertical="center")
        for key, _, _ in COLUMNS:
            cell = ws[f"{COL_LETTER[key]}{row_idx}"]
            cell.border = medium_top
            if key in AMOUNT_KEYS:
                total = sum(
                    (Decimal(str(values_get(e, key))) for e in entries),
                    Decimal(0),
                ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                cell.value = float(total)
                cell.font = tfont
                cell.number_format = INR_FMT
                cell.alignment = Alignment(horizontal="right", vertical="center")
        ws.row_dimensions[row_idx].height = 22
        footer_row = row_idx + 4

    # ── Signature footer — actual chain state, not blank placeholders ────
    # The 7 chain steps are spread across 7 footer columns. Each box shows:
    #   role · approver name · status icon · timestamp
    # so the signed sheet IS the audit trail in a single page.
    afont = Font(name="Calibri", bold=True, size=10, color="000000")
    afont_status = Font(name="Calibri", italic=True, size=9, color="404040")
    # Pick 7 anchor columns spread evenly across the layout. With 20 columns
    # this is roughly every 3 columns — gives each signature a 3-col footprint.
    footer_anchor_keys = [
        "sr_no", "category", "advance_paid", "amount_to_be_paid",
        "net_payable", "ifsc_code", "agreement_copy",
    ]
    steps_by_order = {s.step_order: s for s in (pr.steps or [])}
    for i, anchor_key in enumerate(footer_anchor_keys):
        step = steps_by_order.get(i)
        if step is None:
            continue
        label = PR_FOOTER_LABEL.get(step.role, step.role.value)
        approver = step.approver.name if step.approver else "—"
        decided = (
            step.decided_at.strftime("%d-%m-%Y %H:%M") if step.decided_at else "—"
        )
        status_tag = _STEP_STATUS_TAG.get(step.status, step.status.value)
        cell = ws[f"{COL_LETTER[anchor_key]}{footer_row}"]
        cell.value = f"{label}\n\n{approver}\n{status_tag} · {decided}"
        cell.font = afont if step.status == PRStepStatus.APPROVED else afont_status
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = all_borders
    ws.row_dimensions[footer_row].height = 100

    # Status / paid stamp at the bottom.
    stamp_row = footer_row + 3
    ws.merge_cells(f"A{stamp_row}:{LAST_COL}{stamp_row}")
    stamp_cell = ws[f"A{stamp_row}"]
    if pr.status == PRStatus.PAID:
        paid_date = pr.paid_at.strftime("%d-%m-%Y") if pr.paid_at else "—"
        paid_by = pr.paid_by.name if pr.paid_by else "—"
        stamp_cell.value = f"PAID on {paid_date} by {paid_by}"
        stamp_cell.fill = _color_fill("BBF7D0")
    elif pr.status == PRStatus.APPROVED:
        stamp_cell.value = "APPROVED — ready for payment"
        stamp_cell.fill = _color_fill("DCFCE7")
    elif pr.status == PRStatus.RETURNED:
        stamp_cell.value = "RETURNED — with the preparer"
        stamp_cell.fill = _color_fill("FEE2E2")
    elif pr.status == PRStatus.IN_APPROVAL:
        stamp_cell.value = "IN APPROVAL — chain in progress"
        stamp_cell.fill = _color_fill("FEF3C7")
    else:
        stamp_cell.value = "DRAFT"
        stamp_cell.fill = _color_fill(LIGHT_GRAY)
    stamp_cell.font = Font(name="Calibri", bold=True, size=12, color="000000")
    stamp_cell.alignment = Alignment(horizontal="center", vertical="center")
    stamp_cell.border = all_borders
    ws.row_dimensions[stamp_row].height = 28

    ws.freeze_panes = "A8"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
