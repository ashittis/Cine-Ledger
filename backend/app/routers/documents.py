from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Header
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user
from app.models.user import User, Role, ProjectAssignment
from app.models.document import Document, DocumentType
from app.models.entry import Entry, EntryStatus
from app.models.audit_log import AuditLog
from app.services.s3_service import upload_file, get_presigned_url, delete_file, build_document_key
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
    """Load a Document, confirm its entry still exists, and assert the caller
    has access to that entry's project. Shared by the URL + delete endpoints."""
    doc = (
        await db.execute(select(Document).where(Document.id == doc_id))
    ).scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    entry = await db.get(Entry, doc.entry_id) if doc.entry_id else None
    if entry is None:
        raise HTTPException(status_code=404, detail="Document not found")
    await assert_project_access(db, current_user, entry.project_id)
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
            delete_file(old.s3_key)
            await db.delete(old)

    mime = canonical_mime(file.filename, file.content_type)
    key = build_document_key(entry.project_id, entry_id, file.filename or "file")
    upload_file(file_bytes, key, mime)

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


@router.get("/documents/{doc_id}/url")
async def document_url(
    doc_id: str,
    download: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return a short-lived presigned S3 URL for the document. The frontend
    fetches this with the authenticated `api` client, then points an
    `<img>`/`<iframe>` at the signed URL — which needs no auth header.

    The URL forces the Content-Type S3 returns so PDFs/images render inline
    even when the stored object was mislabeled. `download=true` instead forces
    an attachment download."""
    doc = await _doc_with_access(db, current_user, doc_id)
    mime = canonical_mime(doc.file_name, doc.mime_type)
    if download:
        url = get_presigned_url(
            doc.s3_key,
            expires_in=900,
            response_disposition=f'attachment; filename="{doc.file_name}"',
        )
    else:
        url = get_presigned_url(
            doc.s3_key,
            expires_in=900,
            response_content_type=mime,
            response_disposition="inline",
        )
    return {"url": url, "mime_type": mime, "file_name": doc.file_name}


@router.delete("/documents/{doc_id}")
async def delete_document(
    doc_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
):
    doc = await _doc_with_access(db, current_user, doc_id)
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
    delete_file(doc.s3_key)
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
