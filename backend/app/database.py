from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from app.config import settings

_engine_kwargs: dict = {
    "echo": False,
    "pool_pre_ping": True,          # detect stale/closed sockets before use
    "pool_recycle": settings.DB_POOL_RECYCLE,
}

# QueuePool sizing only applies to server DBs (not SQLite's default pool).
if not settings.DATABASE_URL.startswith("sqlite"):
    _engine_kwargs["pool_size"] = settings.DB_POOL_SIZE
    _engine_kwargs["max_overflow"] = settings.DB_MAX_OVERFLOW

# Postgres (asyncpg): cap query runtime and tag connections for observability.
if "postgresql" in settings.DATABASE_URL:
    _engine_kwargs["connect_args"] = {
        "server_settings": {
            "statement_timeout": str(settings.DB_STATEMENT_TIMEOUT_MS),
            "application_name": "cine-ledger",
        }
    }

engine = create_async_engine(settings.DATABASE_URL, **_engine_kwargs)

AsyncSessionLocal = async_sessionmaker(
    engine, class_=AsyncSession, expire_on_commit=False
)


class Base(DeclarativeBase):
    pass
