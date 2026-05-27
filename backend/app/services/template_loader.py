"""Seed shipped budget templates at backend startup.

Each `SEEDED_TEMPLATES` entry is upserted by `(name, version)`:
  - new (name, version) → insert
  - existing             → update structure/description/is_default

Bumping a template's `version` in the seed file makes it appear as a new
template alongside the old one (so existing projects keep referencing the
version they were seeded from). The model has a unique constraint on
(name, version) — see [app.models.budget_template].
"""
import logging
from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.budget_template import BudgetTemplate
from app.services.seeds.svc_standard_template import SVC_STANDARD_TEMPLATE

log = logging.getLogger(__name__)


SEEDED_TEMPLATES: list[dict] = [
    SVC_STANDARD_TEMPLATE,
]


async def upsert_seeded_templates() -> None:
    """Idempotent — safe to call on every backend boot."""
    async with AsyncSessionLocal() as db:
        for tpl in SEEDED_TEMPLATES:
            existing = (await db.execute(
                select(BudgetTemplate)
                .where(BudgetTemplate.name == tpl["name"])
                .where(BudgetTemplate.version == tpl["version"])
            )).scalar_one_or_none()
            if existing:
                existing.description = tpl["description"]
                existing.is_default = tpl.get("is_default", False)
                existing.structure = tpl["structure"]
                log.info("budget template refreshed: %s v%s", tpl["name"], tpl["version"])
            else:
                db.add(BudgetTemplate(
                    name=tpl["name"],
                    description=tpl["description"],
                    version=tpl["version"],
                    is_default=tpl.get("is_default", False),
                    structure=tpl["structure"],
                ))
                log.info("budget template seeded: %s v%s", tpl["name"], tpl["version"])
        await db.commit()
