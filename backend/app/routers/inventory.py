from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.dependencies.db import get_db
from app.dependencies.auth import get_current_user
from app.models.user import User, Role, ProjectAssignment
from app.models.entry import Entry, EntryStatus

router = APIRouter(prefix="/projects", tags=["inventory"])


@router.get("/{project_id}/inventory")
async def get_inventory(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in [Role.ADMIN, Role.PRODUCER, Role.ACCOUNTS_TEAM]:
        result = await db.execute(
            select(ProjectAssignment)
            .where(ProjectAssignment.user_id == current_user.id)
            .where(ProjectAssignment.project_id == project_id)
        )
        if not result.scalar_one_or_none():
            raise HTTPException(status_code=403, detail="Not assigned to this project")

    result = await db.execute(
        select(Entry)
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
        .where(Entry.status.in_([EntryStatus.APPROVED, EntryStatus.PAYMENT_RELEASED]))
        .order_by(Entry.department, Entry.entry_date)
    )
    entries = result.scalars().all()

    # Department fallback (D2 — single rule shared with the producer dashboard's
    # daily-activity panel): department → head_of_expense → "Uncategorized".
    # Never drop a row into nothing; consistency matters more than the label.
    departments: dict[str, list] = {}
    for e in entries:
        dept = e.department or e.head_of_expense or "Uncategorized"
        if dept not in departments:
            departments[dept] = []
        net = e.net_payable  # Plane A only — never add fund_releases.amount here.
        departments[dept].append({
            "id": e.id,
            "entry_number": e.entry_number,
            "description": e.description,
            "vendor_name": e.vendor_name,
            "category": e.category,
            "department": dept,
            "net_payable": net,
            "status": e.status.value,
        })

    dept_list = [
        {
            "name": dept,
            "items": items,
            "total": sum(i["net_payable"] for i in items),
        }
        for dept, items in departments.items()
    ]
    grand_total = sum(d["total"] for d in dept_list)

    return {"departments": dept_list, "grand_total": grand_total}
