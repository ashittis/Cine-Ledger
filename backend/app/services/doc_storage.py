"""Local-disk storage for uploaded entry documents (bill / aadhar-gst /
agreement copies). Mirrors how the daily Excel sheets are stored on the server
(uploads/sheets) — no S3 dependency. Files live under uploads/documents and are
served by the documents router behind a short-lived signed token.

The relative `key` is stored in the existing Document.s3_key column (name kept
to avoid a migration); it is just a filesystem-relative path now.
"""
import uuid
from pathlib import Path

DOCS_DIR = Path(__file__).parent.parent.parent / "uploads" / "documents"


def build_document_key(project_id: str, entry_id: str, file_name: str) -> str:
    """Relative storage key: <project>/<entry>/<uuid>.<ext>. Stored on the
    Document row; resolved against DOCS_DIR when reading/writing."""
    ext = file_name.rsplit(".", 1)[-1] if "." in file_name else "bin"
    return f"{project_id}/{entry_id}/{uuid.uuid4()}.{ext}"


def document_path(key: str) -> Path:
    return DOCS_DIR / key


def save_document(file_bytes: bytes, key: str) -> str:
    path = DOCS_DIR / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(file_bytes)
    return key


def delete_document(key: str) -> None:
    """Best-effort local delete — never raises if the file is already gone."""
    try:
        p = DOCS_DIR / key
        if p.exists():
            p.unlink()
    except OSError:
        pass
