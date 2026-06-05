"""
Create (or update) the initial admin account WITHOUT dropping any data.

Safe to run against a production database — unlike seed.py, this never drops
or recreates tables. It only inserts an admin user if one does not already
exist for the given email.

Usage (from backend/ with the venv active and DATABASE_URL set):

    ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='StrongPass123!' \
        ADMIN_NAME='Admin' python create_admin.py

On Windows PowerShell:

    $env:ADMIN_EMAIL='you@example.com'; $env:ADMIN_PASSWORD='StrongPass123!'; `
        $env:ADMIN_NAME='Admin'; python create_admin.py

If the env vars are omitted, the defaults below are used. Change the password
from the app after first login.
"""
import asyncio
import os

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.user import User, Role, InviteStatus
from app.services.auth_service import hash_password

ADMIN_NAME = os.getenv("ADMIN_NAME", "Admin")
ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "admin@cineledger.com")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "ChangeMe123!")


async def create_admin() -> None:
    async with AsyncSessionLocal() as db:
        existing = await db.scalar(select(User).where(User.email == ADMIN_EMAIL))
        if existing is not None:
            print(f"Admin already exists: {ADMIN_EMAIL} — nothing to do.")
            return

        db.add(
            User(
                name=ADMIN_NAME,
                email=ADMIN_EMAIL,
                password_hash=hash_password(ADMIN_PASSWORD),
                role=Role.ADMIN,
                invite_status=InviteStatus.ACCEPTED,
            )
        )
        await db.commit()

        print("\nAdmin account created.")
        print(f"  Email:    {ADMIN_EMAIL}")
        print(f"  Password: {ADMIN_PASSWORD}")
        print("\n  Change the password after first login.\n")


if __name__ == "__main__":
    asyncio.run(create_admin())
