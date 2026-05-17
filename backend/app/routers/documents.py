from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user
from app.models.user import User, Role, ProjectAssignment
from app.models.document import Document
from app.models.entry import Entry, EntryStatus
from app.services.s3_service import upload_file, get_presigned_url, delete_file, build_document_key

router = APIRouter(tags=["documents"])

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"}
MAX_SIZE = 10 * 1024 * 1024  # 10MB


@router.post("/entries/{entry_id}/documents", status_code=201)
async def upload_document(
    entry_id: str,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if file.content_type not in ALLOWED_MIME:
        raise HTTPException(status_code=400, detail="Only images and PDFs are allowed")

    entry = await db.get(Entry, entry_id)
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")

    file_bytes = await file.read()
    if len(file_bytes) > MAX_SIZE:
        raise HTTPException(status_code=400, detail="File exceeds 10MB limit")

    key = build_document_key(entry.project_id, entry_id, file.filename or "file")
    upload_file(file_bytes, key, file.content_type)

    doc = Document(
        entry_id=entry_id,
        file_name=file.filename or "upload",
        mime_type=file.content_type,
        s3_key=key,
        size_bytes=len(file_bytes),
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)
    return {"id": doc.id, "file_name": doc.file_name, "size_bytes": doc.size_bytes}


@router.get("/documents/{doc_id}/download")
async def download_document(
    doc_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    url = get_presigned_url(doc.s3_key, expires_in=900)
    return RedirectResponse(url=url, status_code=302)


@router.delete("/documents/{doc_id}")
async def delete_document(
    doc_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(select(Document).where(Document.id == doc_id))
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    entry = await db.get(Entry, doc.entry_id)
    if entry.created_by_id != current_user.id and current_user.role != Role.ADMIN:
        raise HTTPException(status_code=403, detail="Not authorized")
    if entry.status not in [EntryStatus.PENDING, EntryStatus.FLAGGED]:
        raise HTTPException(status_code=400, detail="Cannot delete documents from reviewed entries")

    delete_file(doc.s3_key)
    await db.delete(doc)
    await db.commit()
    return {"message": "Document deleted"}
