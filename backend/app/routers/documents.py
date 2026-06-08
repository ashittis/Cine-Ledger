from datetime import datetime, timedelta
from jose import JWTError, jwt
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Header
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.config import settings
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user, ALGORITHM
from app.models.user import User, Role, ProjectAssignment
from app.models.document import Document, DocumentType
from app.models.entry import Entry, EntryStatus
from app.models.audit_log import AuditLog
from app.services.doc_storage import (
    save_document, delete_document, build_document_key, document_path,
)
from app.services.realtime_bus import RealtimeBus
from app.dependencies.access import assert_project_access


async def _publish_entry_update(db: AsyncSession, entry_id: str, client_id: str | None) -> None:
    """Re-load the entry with the relationships _entry_to_out needs and fan
    out an `updated` event on the project's entries stream so other viewers
    see the new bill_copy / aadhar_gst_copy state in real time."""
    from app.routers.entries import _entry_to_out  # local import avoids cycle
    full = (await db.execute(
        select(Entry)
        .where(Entry.id == entry_id)
        .options(
            selectinload(Entry.documents),
            selectinload(Entry.audit_logs).selectinload(AuditLog.user),
            selectinload(Entry.created_by),
        )
    )).scalar_one_or_none()
    if not full:
        return
    await RealtimeBus.publish(
        f"project:{full.project_id}:entries",
        {
            "type": "updated",
            "client_id": client_id,
            "row": _entry_to_out(full).model_dump(mode="json"),
        },
    )

router = APIRouter(tags=["documents"])

ALLOWED_DOC_MIME = {
    "application/pdf",
    "application/msword",  # .doc
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",  # .docx
}
ALLOWED_DOC_EXT = (".pdf", ".doc", ".docx")
MAX_SIZE = 10 * 1024 * 1024  # 10MB


def _is_allowed_upload(content_type: str | None, filename: str | None) -> bool:
    """Allow any image, plus PDF / Word documents. Falls back to the file
    extension because some browsers mislabel .docx as application/octet-stream."""
    ct = (content_type or "").split(";")[0].strip().lower()
    if ct.startswith("image/"):
        return True
    if ct in ALLOWED_DOC_MIME:
        return True
    name = (filename or "").lower()
    return name.endswith(ALLOWED_DOC_EXT)


_MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
    ".heic": "image/heic",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def canonical_mime(file_name: str | None, stored_mime: str | None) -> str:
    """Resolve a trustworthy MIME type. Browsers often mislabel uploads
    (commonly `application/octet-stream`), which makes S3 serve the file as a
    download. Prefer the file extension; fall back to a sane stored type."""
    name = (file_name or "").lower()
    dot = name.rfind(".")
    ext = name[dot:] if dot != -1 else ""
    if ext in _MIME_BY_EXT:
        return _MIME_BY_EXT[ext]
    m = (stored_mime or "").split(";")[0].strip().lower()
    if m and m != "application/octet-stream":
        return m
    return "application/octet-stream"


async def _doc_with_access(db: AsyncSession, current_user: User, doc_id: str) -> Document:
    """Load a Document and assert the caller has access to its owning project.
    A document belongs to either an entry (PR line item) or a budget line
    (a registered vendor). Shared by the URL + delete endpoints."""
    from app.models.budget_line import BudgetLine
    doc = (
        await db.execute(select(Document).where(Document.id == doc_id))
    ).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    project_id: str | None = None
    if doc.entry_id:
        entry = await db.get(Entry, doc.entry_id)
        project_id = entry.project_id if entry else None
    elif doc.budget_line_id:
        line = await db.get(BudgetLine, doc.budget_line_id)
        project_id = line.project_id if line else None
    if project_id is None:
        raise HTTPException(status_code=404, detail="Document not found")
    await assert_project_access(db, current_user, project_id)
    return doc


@router.post("/entries/{entry_id}/documents", status_code=201)
async def upload_document(
    entry_id: str,
    file: UploadFile = File(...),
    doc_type: str = Form("other"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    if not _is_allowed_upload(file.content_type, file.filename):
        raise HTTPException(
            status_code=400,
            detail="Only image, PDF and Word files are allowed",
        )

    try:
        dtype = DocumentType(doc_type)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid document type")

    entry = await db.get(Entry, entry_id)
    if not entry or entry.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Entry not found")
    await assert_project_access(db, current_user, entry.project_id)

    file_bytes = await file.read()
    if len(file_bytes) > MAX_SIZE:
        raise HTTPException(status_code=400, detail="File exceeds 10MB limit")

    # Replace semantics: a Bill Copy / Aadhar-GST Copy slot holds at most one file.
    if dtype != DocumentType.OTHER:
        existing = (
            await db.execute(
                select(Document)
                .where(Document.entry_id == entry_id)
                .where(Document.doc_type == dtype)
            )
        ).scalars().all()
        for old in existing:
            delete_document(old.s3_key)
            await db.delete(old)

    mime = canonical_mime(file.filename, file.content_type)
    key = build_document_key(entry.project_id, entry_id, file.filename or "file")
    save_document(file_bytes, key)

    doc = Document(
        entry_id=entry_id,
        file_name=file.filename or "upload",
        mime_type=mime,
        s3_key=key,
        size_bytes=len(file_bytes),
        doc_type=dtype,
    )
    db.add(doc)
    # Mirror the doc-presence flag onto the entry so listings / aggregations
    # don't have to JOIN on documents every time. This used to be set by the
    # drawer's separate PATCH; for inline grid uploads we set it here.
    if dtype == DocumentType.BILL_COPY:
        entry.has_bill_copy = True
    elif dtype == DocumentType.AADHAR_GST_COPY:
        entry.has_aadhar_gst_copy = True
    elif dtype == DocumentType.AGREEMENT_COPY:
        entry.has_agreement_copy = True
    await db.commit()
    await db.refresh(doc)

    # Fan out an entry update so other collaborators see the cell flip.
    await _publish_entry_update(db, entry_id, x_client_id)

    return {
        "id": doc.id,
        "file_name": doc.file_name,
        "size_bytes": doc.size_bytes,
        "doc_type": doc.doc_type.value,
    }


@router.post("/budget-lines/{line_id}/documents", status_code=201)
async def upload_vendor_document(
    line_id: str,
    file: UploadFile = File(...),
    doc_type: str = Form("other"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Attach a document (Aadhar/GST copy, Agreement copy) to a registered
    vendor (budget line). Mirrors the entry upload with replace-semantics per
    doc_type, but scoped to a budget line instead of an entry."""
    from app.models.budget_line import BudgetLine

    if not _is_allowed_upload(file.content_type, file.filename):
        raise HTTPException(status_code=400, detail="Only image, PDF and Word files are allowed")
    try:
        dtype = DocumentType(doc_type)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid document type")

    line = await db.get(BudgetLine, line_id)
    if not line or line.deleted_at is not None:
        raise HTTPException(status_code=404, detail="Vendor not found")
    await assert_project_access(db, current_user, line.project_id)

    file_bytes = await file.read()
    if len(file_bytes) > MAX_SIZE:
        raise HTTPException(status_code=400, detail="File exceeds 10MB limit")

    # Replace semantics: one file per (budget_line, doc_type) slot.
    if dtype != DocumentType.OTHER:
        existing = (await db.execute(
            select(Document)
            .where(Document.budget_line_id == line_id)
            .where(Document.doc_type == dtype)
        )).scalars().all()
        for old in existing:
            delete_document(old.s3_key)
            await db.delete(old)

    mime = canonical_mime(file.filename, file.content_type)
    key = build_document_key(line.project_id, line_id, file.filename or "file")
    save_document(file_bytes, key)

    doc = Document(
        budget_line_id=line_id,
        file_name=file.filename or "upload",
        mime_type=mime,
        s3_key=key,
        size_bytes=len(file_bytes),
        doc_type=dtype,
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)

    return {
        "id": doc.id,
        "file_name": doc.file_name,
        "size_bytes": doc.size_bytes,
        "doc_type": doc.doc_type.value,
    }


def _mint_doc_token(doc_id: str, expires_in: int = 3600) -> str:
    """Short-lived signed token authorizing GET of one document. Used in the
    /raw URL so an <img>/<iframe> can load the file without an auth header —
    the same access model the old presigned S3 URL provided."""
    payload = {
        "doc": doc_id,
        "scope": "doc",
        "exp": datetime.utcnow() + timedelta(seconds=expires_in),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


@router.get("/documents/{doc_id}/url")
async def document_url(
    doc_id: str,
    download: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return a short-lived, token-signed URL to the locally-stored document.
    The frontend fetches this with the authenticated `api` client, then points
    an `<img>`/`<iframe>` (or navigates) at the returned URL — which carries its
    own token so it needs no auth header. `download=true` forces an attachment.

    The URL is relative (`/api/v1/...`) so it resolves against the app origin
    and is proxied to the backend in both dev and production."""
    doc = await _doc_with_access(db, current_user, doc_id)
    mime = canonical_mime(doc.file_name, doc.mime_type)
    token = _mint_doc_token(doc.id)
    url = f"/api/v1/documents/{doc.id}/raw?token={token}"
    if download:
        url += "&download=true"
    return {"url": url, "mime_type": mime, "file_name": doc.file_name}


@router.get("/documents/{doc_id}/raw")
async def document_raw(
    doc_id: str,
    token: str,
    download: bool = False,
    db: AsyncSession = Depends(get_db),
):
    """Stream the document file. Authorized by the short-lived `token` minted by
    /documents/{id}/url (NOT the session bearer) so browsers can load it in an
    <img>/<iframe>. Renders inline by default; `download=true` forces a save."""
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=403, detail="Invalid or expired link")
    if payload.get("scope") != "doc" or payload.get("doc") != doc_id:
        raise HTTPException(status_code=403, detail="Invalid link")

    doc = (await db.execute(select(Document).where(Document.id == doc_id))).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    path = document_path(doc.s3_key)
    if not path.exists():
        raise HTTPException(status_code=404, detail="File not found")

    mime = canonical_mime(doc.file_name, doc.mime_type)
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path,
        media_type=mime,
        headers={"Content-Disposition": f'{disposition}; filename="{doc.file_name}"'},
    )


@router.delete("/documents/{doc_id}")
async def delete_document(
    doc_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    doc = await _doc_with_access(db, current_user, doc_id)

    # Vendor (budget-line) documents have no entry/approval lifecycle — access
    # was already asserted above; just delete the file + row.
    if doc.budget_line_id and not doc.entry_id:
        delete_document(doc.s3_key)
        await db.delete(doc)
        await db.commit()
        return {"message": "Document deleted"}

    entry = await db.get(Entry, doc.entry_id)
    is_accountant = current_user.role in (Role.ACCOUNTS_TEAM, Role.ADMIN)
    if entry.created_by_id != current_user.id and not is_accountant:
        raise HTTPException(status_code=403, detail="Not authorized")
    allowed = [EntryStatus.PENDING, EntryStatus.FLAGGED]
    if is_accountant:
        allowed.append(EntryStatus.UNDER_REVIEW)
    if entry.status not in allowed:
        raise HTTPException(status_code=400, detail="Cannot delete documents from reviewed entries")

    dtype = doc.doc_type
    delete_document(doc.s3_key)
    await db.delete(doc)
    # If this was the last doc of its kind, clear the matching flag on the entry.
    if dtype in (DocumentType.BILL_COPY, DocumentType.AADHAR_GST_COPY, DocumentType.AGREEMENT_COPY):
        remaining = (await db.execute(
            select(Document)
            .where(Document.entry_id == entry.id)
            .where(Document.doc_type == dtype)
            .where(Document.id != doc_id)
        )).scalars().first()
        if not remaining:
            if dtype == DocumentType.BILL_COPY:
                entry.has_bill_copy = False
            elif dtype == DocumentType.AADHAR_GST_COPY:
                entry.has_aadhar_gst_copy = False
            else:
                entry.has_agreement_copy = False
    await db.commit()

    await _publish_entry_update(db, entry.id, x_client_id)
    return {"message": "Document deleted"}
