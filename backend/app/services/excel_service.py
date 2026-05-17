"""
Generates the daily expense sheet Excel matching the production format.
Saves locally to uploads/sheets/{project_id}/{date}.xlsx.
Also uploads to S3 if configured.
"""
import io
from pathlib import Path
from datetime import date
from decimal import Decimal
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.entry import Entry, EntryStatus
from app.models.project import Project
from app.models.document import Document

NAVY = "1A2B4A"
WHITE = "FFFFFF"
LIGHT_GRAY = "F3F4F6"
STATUS_COLORS = {
    EntryStatus.PENDING:          "FEF3C7",
    EntryStatus.UNDER_REVIEW:     "DBEAFE",
    EntryStatus.APPROVED:         "DCFCE7",
    EntryStatus.FLAGGED:          "FEE2E2",
    EntryStatus.PAYMENT_RELEASED: "BBF7D0",
}

COLUMNS = [
    ("A", "Party Name", 30),
    ("B", "Head of Expenses", 22),
    ("C", "Description", 40),
    ("D", "Budget", 14),
    ("E", "Total Bill Received", 18),
    ("F", "Advanced Paid Till Date", 20),
    ("G", "Balance Amt Payable", 18),
    ("H", "Amount to be paid now", 20),
    ("I", "GST", 12),
    ("J", "TDS", 12),
    ("K", "Net Payable", 14),
    ("L", "BENEFICIARY ACCOUNT", 25),
    ("M", "Account no", 18),
    ("N", "IFSC code", 14),
    ("O", "PAN NO.", 14),
    ("P", "GST (Reg. No.)", 18),
    ("Q", "BILL COPY", 12),
    ("R", "ADHAR COPY/GST COPY", 20),
    ("S", "Attachment", 32),
]

LAST_COL = "S"

AMOUNT_COLS = {"D", "E", "F", "G", "H", "I", "J", "K"}
INR_FMT = '₹#,##0.00'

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


def _build_workbook(
    project: Project,
    entries: list,
    sheet_date: date,
    doc_map: dict[str, list[tuple[str, str]]] | None = None,
) -> bytes:
    """doc_map: {entry_id: [(filename, url), ...]}"""
    doc_map = doc_map or {}
    wb = Workbook()
    ws = wb.active
    ws.title = f"{project.code}"

    # Header block (rows 1-4)
    for row, text in [
        (1, f"Party Name: {project.production_house_name}"),
        (2, f"Project: {project.name}    Code: {project.code}"),
        (3, f"Regulation No - {project.regulation_number}"),
        (4, sheet_date.strftime("%d-%m-%Y")),
    ]:
        ws.merge_cells(f"A{row}:{LAST_COL}{row}")
        cell = ws[f"A{row}"]
        cell.value = text
        cell.font = Font(name="Calibri", bold=True, size=11 if row > 1 else 12, color=NAVY)
        cell.alignment = Alignment(horizontal="left", vertical="center")
        ws.row_dimensions[row].height = 20

    # Column headers (row 5)
    hfill = _navy_fill()
    hfont = Font(name="Calibri", bold=True, color=WHITE, size=10)
    halign = Alignment(horizontal="center", vertical="center", wrap_text=True)
    for col_letter, col_name, col_width in COLUMNS:
        cell = ws[f"{col_letter}5"]
        cell.value = col_name
        cell.fill = hfill
        cell.font = hfont
        cell.alignment = halign
        cell.border = header_border
        ws.column_dimensions[col_letter].width = col_width
    ws.row_dimensions[5].height = 30

    # Data rows
    row_idx = 6
    for entry in entries:
        sfill = _color_fill(STATUS_COLORS.get(entry.status, LIGHT_GRAY))
        rfont = Font(name="Calibri", size=10)
        row_data = {
            "A": entry.vendor_name,
            "B": entry.category,
            "C": entry.description,
            "D": float(entry.budget_allocated or 0),
            "E": float(entry.total_bill_amount),
            "F": float(entry.advance_paid or 0),
            "G": float(entry.balance_amt_payable),
            "H": float(entry.amount_to_be_paid),
            "I": float(entry.gst_amount or 0),
            "J": float(entry.tds_amount or 0),
            "K": float(entry.net_payable),
            "L": entry.bank_account_name,
            "M": entry.bank_account_number,
            "N": entry.ifsc_code,
            "O": entry.pan_number,
            "P": entry.gst_number,
            "Q": "Yes" if entry.has_bill_copy else "No",
            "R": "Yes" if entry.has_aadhar_gst_copy else "No",
        }
        for col_letter, _, _ in COLUMNS:
            if col_letter == "S":
                continue  # handled separately below
            cell = ws[f"{col_letter}{row_idx}"]
            cell.value = row_data[col_letter]
            cell.fill = sfill
            cell.font = rfont
            cell.border = all_borders
            if col_letter in AMOUNT_COLS:
                cell.number_format = INR_FMT
                cell.alignment = Alignment(horizontal="right", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        # Attachment column (S)
        s_cell = ws[f"S{row_idx}"]
        s_cell.fill = sfill
        s_cell.border = all_borders
        docs = doc_map.get(entry.id, [])
        if docs:
            filename, url = docs[0]
            label = filename if len(docs) == 1 else f"{filename} (+{len(docs)-1} more)"
            s_cell.value = label
            if url:
                s_cell.hyperlink = url
                s_cell.font = Font(name="Calibri", size=10, color="0563C1", underline="single")
            else:
                s_cell.font = Font(name="Calibri", size=10)
        else:
            s_cell.value = "—"
            s_cell.font = Font(name="Calibri", size=10, color="AAAAAA")
        s_cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)

        ws.row_dimensions[row_idx].height = 18
        row_idx += 1

    # Totals row
    tfill = _navy_fill()
    tfont = Font(name="Calibri", bold=True, color=WHITE, size=10)
    ws[f"A{row_idx}"] = "TOTALS"
    ws[f"A{row_idx}"].fill = tfill
    ws[f"A{row_idx}"].font = tfont
    ws[f"A{row_idx}"].border = header_border
    ws.merge_cells(f"A{row_idx}:C{row_idx}")
    field_map = {"D":"budget_allocated","E":"total_bill_amount","F":"advance_paid",
                 "G":"balance_amt_payable","H":"amount_to_be_paid","I":"gst_amount",
                 "J":"tds_amount","K":"net_payable"}
    for col, attr in field_map.items():
        val = sum(float(getattr(e, attr) or 0) for e in entries)
        cell = ws[f"{col}{row_idx}"]
        cell.value = val
        cell.fill = tfill
        cell.font = tfont
        cell.number_format = INR_FMT
        cell.alignment = Alignment(horizontal="right", vertical="center")
        cell.border = header_border
    for col in ["L","M","N","O","P","Q","R","S"]:
        ws[f"{col}{row_idx}"].fill = tfill
        ws[f"{col}{row_idx}"].border = header_border
    ws.row_dimensions[row_idx].height = 22

    # Footer approval row
    footer_row = row_idx + 2
    approvals = [
        ("A","Prepared by:\nAccountant"), ("C","Authorised by:\nAudit"),
        ("E","1st Approval by:\nFinance Controller"), ("H","2nd Approval by:\nExecutive Producer"),
        ("K","4th Approval by:\nCEO"), ("N","Final Approval By:\nChairman"),
    ]
    afont = Font(name="Calibri", bold=True, size=9, color=NAVY)
    for col, text in approvals:
        cell = ws[f"{col}{footer_row}"]
        cell.value = text
        cell.font = afont
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[footer_row].height = 36
    ws.freeze_panes = "A6"

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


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
                .order_by(Entry.entry_number)
            )
            entries = entries_result.scalars().all()

            # Fetch all documents for these entries in one query
            entry_ids = [e.id for e in entries]
            doc_map: dict[str, list[tuple[str, str]]] = {}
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
                    doc_map.setdefault(doc.entry_id, []).append((doc.file_name, url))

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
