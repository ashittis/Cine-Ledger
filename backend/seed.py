"""
Reset the database and create the initial admin account.
Run from backend/ with venv active: venv/Scripts/python.exe seed.py
"""
import asyncio
from app.database import AsyncSessionLocal, engine, Base
from app.models.user import User, Role, InviteStatus
from app.services.auth_service import hash_password

ADMIN_NAME     = "Admin"
ADMIN_EMAIL    = "akashsubbu03@gmail.com"
ADMIN_PASSWORD = "Lorven@2024"


async def reset_and_seed():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        db.add(User(
            name=ADMIN_NAME,
            email=ADMIN_EMAIL,
            password_hash=hash_password(ADMIN_PASSWORD),
            role=Role.ADMIN,
            invite_status=InviteStatus.ACCEPTED,
        ))
        await db.commit()

    print("\nDatabase reset complete")
    print(f"\n  Admin login")
    print(f"  Email:    {ADMIN_EMAIL}")
    print(f"  Password: {ADMIN_PASSWORD}")
    print("\n  Change the password after first login.\n")


if __name__ == "__main__":
    asyncio.run(reset_and_seed())
