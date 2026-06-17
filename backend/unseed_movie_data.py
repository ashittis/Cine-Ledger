"""
Remove all data created by seed_movie_data.py and seed_tmb.py.

Run from backend/ with venv active:
    venv/Scripts/python.exe unseed_movie_data.py
"""
import asyncio
from sqlalchemy import select, text
from app.database import AsyncSessionLocal

PROJECT_CODE = "VK-01"

SEED_EMAILS = [
    "karthik.accountant@lorvenaistudio.com",
    "meena.audit@lorvenaistudio.com",
    "rajesh.ep@lorvenaistudio.com",
    "priya.accounts@lorvenaistudio.com",
    "venkat.fc@lorvenaistudio.com",
    "sundar.ceo@lorvenaistudio.com",
    "anand.producer@lorvenaistudio.com",
]


async def unseed():
    async with AsyncSessionLocal() as db:

        # Get the project id first
        row = (await db.execute(
            text("SELECT id, name FROM projects WHERE code = :code"),
            {"code": PROJECT_CODE},
        )).first()

        if not row:
            print(f"Project {PROJECT_CODE} not found -- nothing to delete.")
        else:
            project_id, project_name = row

            # Delete in FK dependency order (raw SQL bypasses ORM cascade quirks)
            steps = [
                ("payment_releases",         "pr_id IN (SELECT id FROM payment_requisitions WHERE project_id = :pid)"),
                ("pr_approval_steps",        "pr_id IN (SELECT id FROM payment_requisitions WHERE project_id = :pid)"),
                ("payment_requisitions",     "project_id = :pid"),
                ("entries",                  "project_id = :pid"),
                ("budget_lines",             "project_id = :pid"),
                ("total_movie_budget_lines", "project_id = :pid"),
                ("payment_batches",          "project_id = :pid"),
                ("project_assignments",      "project_id = :pid"),
                ("projects",                 "id = :pid"),
            ]
            for table, condition in steps:
                result = await db.execute(
                    text(f"DELETE FROM {table} WHERE {condition}"),
                    {"pid": project_id},
                )
                if result.rowcount:
                    print(f"  Deleted {result.rowcount:>3} row(s) from {table}")

            print(f"Removed project: {project_name} [{PROJECT_CODE}]")

        # Delete seed users
        deleted = 0
        for email in SEED_EMAILS:
            result = await db.execute(
                text("DELETE FROM users WHERE email = :email"),
                {"email": email},
            )
            if result.rowcount:
                print(f"  Deleted user: {email}")
                deleted += 1

        await db.commit()
        print(f"\nDone. Removed project + {deleted} seed users.")


if __name__ == "__main__":
    asyncio.run(unseed())
