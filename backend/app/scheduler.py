"""
APScheduler daily EOD job: generates & emails the daily sheet for every active project.
Runs at 23:55 every day.
"""
from datetime import date
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from app.database import AsyncSessionLocal
from app.models.project import Project
from app.models.user import User, Role, ProjectAssignment
from app.models.entry import Entry, EntryStatus
from app.services.excel_service import generate_daily_sheet
from app.services.email_service import send_daily_excel_email

scheduler = AsyncIOScheduler()


async def collect_project_recipients(db, project: Project) -> list[str]:
    """Return deduplicated email list: project.accountant_email + all assigned active users + all admins/producers."""
    recipients: set[str] = set()
    if project.accountant_email:
        recipients.add(project.accountant_email)
    for assignment in project.assignments:
        if assignment.user and assignment.user.is_active and assignment.user.email:
            recipients.add(assignment.user.email)
    # Admins and producers see all projects
    ap_result = await db.execute(
        select(User)
        .where(User.role.in_([Role.ADMIN, Role.PRODUCER]))
        .where(User.is_active == True)
        .where(User.deleted_at.is_(None))
    )
    for u in ap_result.scalars().all():
        if u.email:
            recipients.add(u.email)
    return list(recipients)


async def send_sheet_for_project(project_id: str, sheet_date: date):
    """Standalone helper: generate sheet + collect recipients + send email for one project+date."""
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(Project)
            .where(Project.id == project_id)
            .options(selectinload(Project.assignments).selectinload(ProjectAssignment.user))
        )
        project = result.scalar_one_or_none()
        if not project:
            return

        await generate_daily_sheet(project.id, sheet_date)

        count_result = await db.execute(
            select(func.count(Entry.id))
            .where(Entry.project_id == project.id)
            .where(Entry.entry_date == sheet_date)
        )
        entry_count = count_result.scalar() or 0

        total_result = await db.execute(
            select(func.coalesce(func.sum(Entry.amount_to_be_paid), 0))
            .where(Entry.project_id == project.id)
            .where(Entry.entry_date == sheet_date)
        )
        total_amount = float(total_result.scalar() or 0)

        pending_result = await db.execute(
            select(func.count(Entry.id))
            .where(Entry.project_id == project.id)
            .where(Entry.entry_date == sheet_date)
            .where(Entry.status.in_([EntryStatus.PENDING, EntryStatus.UNDER_REVIEW]))
        )
        pending_count = pending_result.scalar() or 0

        recipients = await collect_project_recipients(db, project)
        if recipients:
            send_daily_excel_email(
                to_emails=recipients,
                project_id=project.id,
                project_name=project.name,
                project_code=project.code,
                sheet_date=sheet_date,
                entry_count=entry_count,
                total_amount=total_amount,
                pending_count=pending_count,
            )


async def _send_all_daily_sheets():
    today = date.today()
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(Project)
            .where(Project.is_active == True)
            .options(selectinload(Project.assignments).selectinload(ProjectAssignment.user))
        )
        projects = result.scalars().all()

        # Load admins/producers once (they receive emails for all projects)
        ap_result = await db.execute(
            select(User)
            .where(User.role.in_([Role.ADMIN, Role.PRODUCER]))
            .where(User.is_active == True)
            .where(User.deleted_at.is_(None))
        )
        global_users = [u for u in ap_result.scalars().all() if u.email]

        for project in projects:
            await generate_daily_sheet(project.id, today)

            count_result = await db.execute(
                select(func.count(Entry.id))
                .where(Entry.project_id == project.id)
                .where(Entry.entry_date == today)
            )
            entry_count = count_result.scalar() or 0

            total_result = await db.execute(
                select(func.coalesce(func.sum(Entry.amount_to_be_paid), 0))
                .where(Entry.project_id == project.id)
                .where(Entry.entry_date == today)
            )
            total_amount = float(total_result.scalar() or 0)

            pending_result = await db.execute(
                select(func.count(Entry.id))
                .where(Entry.project_id == project.id)
                .where(Entry.entry_date == today)
                .where(Entry.status.in_([EntryStatus.PENDING, EntryStatus.UNDER_REVIEW]))
            )
            pending_count = pending_result.scalar() or 0

            recipients: set[str] = set()
            if project.accountant_email:
                recipients.add(project.accountant_email)
            for assignment in project.assignments:
                if assignment.user and assignment.user.is_active and assignment.user.email:
                    recipients.add(assignment.user.email)
            for u in global_users:
                recipients.add(u.email)

            if recipients:
                send_daily_excel_email(
                    to_emails=list(recipients),
                    project_id=project.id,
                    project_name=project.name,
                    project_code=project.code,
                    sheet_date=today,
                    entry_count=entry_count,
                    total_amount=total_amount,
                    pending_count=pending_count,
                )


def start_scheduler():
    scheduler.add_job(
        _send_all_daily_sheets,
        trigger="cron",
        hour=23,
        minute=55,
        id="daily_sheet_email",
        replace_existing=True,
    )
    scheduler.start()


def stop_scheduler():
    scheduler.shutdown(wait=False)
