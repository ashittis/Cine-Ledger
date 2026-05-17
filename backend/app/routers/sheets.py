from datetime import date as date_type
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user
from app.models.user import User, Role, ProjectAssignment
from app.models.project import Project
from app.models.entry import Entry, EntryStatus
from app.services.excel_service import generate_daily_sheet, local_sheet_path, SHEETS_DIR

router = APIRouter(prefix="/projects", tags=["sheets"])


async def _assert_access(db: AsyncSession, current_user: User, project_id: str):
    if current_user.role in [Role.ADMIN, Role.PRODUCER, Role.ACCOUNTANT]:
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
