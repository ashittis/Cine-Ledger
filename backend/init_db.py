"""
Initialise a FRESH production database schema WITHOUT destroying data.

Unlike seed.py (which drops every table first), this only CREATES tables that
do not yet exist. The base schema in this project is created from the SQLAlchemy
models via metadata.create_all(); the Alembic migrations only apply incremental
ALTERs on top. So the correct first-time setup for a brand-new database is:

    python init_db.py        # create the current schema from the models
    alembic stamp head       # record migrations as already applied
    python create_admin.py   # create the first admin user

Running create_all() against a database that already has the tables is a no-op,
so this script is safe to re-run.
"""
import asyncio

from app.database import engine, Base
import app.models  # noqa: F401 — importing registers every table on Base.metadata


async def init() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await engine.dispose()
    print("Schema created (existing tables left untouched).")
    print("Next: run `alembic stamp head`, then `python create_admin.py`.")


if __name__ == "__main__":
    asyncio.run(init())
