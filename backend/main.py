from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from app.routers import auth, users, projects, entries, documents, notifications, inventory, sheets, budget, budget_templates, payment_batches, realtime, search, movie_budget, movie_budget_templates, daily_budget, estimated_budget_templates, fund_ledger, payment_requisitions, total_movie_budget
from app.scheduler import start_scheduler, stop_scheduler
from app.services.template_loader import upsert_seeded_templates
from app.services.estimated_budget_template_service import upsert_system_templates
from app.database import AsyncSessionLocal
from app.config import settings


@asynccontextmanager
async def lifespan(app: FastAPI):
    await upsert_seeded_templates()
    # Phase 3: seed the shipped Estimated Budget templates (idempotent).
    async with AsyncSessionLocal() as _db:
        await upsert_system_templates(_db)
        await _db.commit()
    start_scheduler()
    yield
    stop_scheduler()


app = FastAPI(
    title="Cine Ledger API",
    version="1.0.0",
    lifespan=lifespan,
    redirect_slashes=False,
)

# Allowed browser origins. Local dev origins are always permitted; the
# production frontend origin is read from FRONTEND_URL (set in .env). Extra
# origins can be supplied via CORS_EXTRA_ORIGINS as a comma-separated list.
_cors_origins = {
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
}
if settings.FRONTEND_URL:
    _cors_origins.add(settings.FRONTEND_URL.rstrip("/"))
for _extra in settings.CORS_EXTRA_ORIGINS.split(","):
    _extra = _extra.strip().rstrip("/")
    if _extra:
        _cors_origins.add(_extra)

app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(_cors_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

PREFIX = "/api/v1"
app.include_router(auth.router, prefix=PREFIX)
app.include_router(users.router, prefix=PREFIX)
app.include_router(projects.router, prefix=PREFIX)
app.include_router(entries.router, prefix=PREFIX)
app.include_router(documents.router, prefix=PREFIX)
app.include_router(notifications.router, prefix=PREFIX)
app.include_router(inventory.router, prefix=PREFIX)
app.include_router(sheets.router, prefix=PREFIX)
app.include_router(budget.router, prefix=PREFIX)
app.include_router(budget_templates.router, prefix=PREFIX)
app.include_router(payment_batches.router, prefix=PREFIX)
app.include_router(realtime.router, prefix=PREFIX)
app.include_router(search.router, prefix=PREFIX)
app.include_router(movie_budget.router, prefix=PREFIX)
app.include_router(movie_budget_templates.router, prefix=PREFIX)
app.include_router(daily_budget.router, prefix=PREFIX)
app.include_router(estimated_budget_templates.router, prefix=PREFIX)
app.include_router(fund_ledger.router, prefix=PREFIX)
app.include_router(payment_requisitions.router, prefix=PREFIX)
app.include_router(total_movie_budget.router, prefix=PREFIX)


@app.get("/health")
def health():
    return {"status": "ok"}
