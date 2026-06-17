"""
Seed Total Movie Budget (TMB) lines for project VK-01 so the Budget
Breakdown page shows populated phase cards and drill-down entries.

Run from backend/ with venv active:
    venv/Scripts/python.exe seed_tmb.py

What it does
------------
1. Updates the project's custom_taxonomy to add head_phases + head_groups
   so all our custom heads (Camera & Lighting, Art Department, etc.) are
   correctly bucketed into Pre Production / Running Process / Post Production.

2. Inserts TotalMovieBudgetLine rows covering every head+sub used by the
   existing entries PLUS a few pre-production lines (script, talent, etc.)
   that show budgeted-but-not-yet-spent amounts.

Safe to re-run -- checks if TMB lines already exist for VK-01 first.
"""
import asyncio
from decimal import Decimal

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.project import Project
from app.models.total_movie_budget_line import TotalMovieBudgetLine
from app.models.user import User

PROJECT_CODE = "VK-01"

# Phase assignments for our custom heads.
# These go into project.custom_taxonomy.head_phases so the frontend
# useProjectTaxonomy.phaseOf() can bucket them correctly.
HEAD_PHASES = {
    # Running Process heads
    "Camera & Lighting":  "Running Process",
    "Art Department":     "Running Process",
    "Catering":           "Running Process",
    "Transport & Fuel":   "Running Process",
    "Costume & Makeup":   "Running Process",
    "Sound":              "Running Process",
    # Post Production heads
    "VFX":                "Post Production",
    "Post Production":    "Post Production",
    # Pre Production heads
    "Script":             "Pre Production",
    "Talent":             "Pre Production",
    "Direction":          "Pre Production",
    "Miscellaneous":      "Pre Production",
}

HEAD_GROUPS = {
    "Camera & Lighting":  "PRODUCTION/SHOOTING EXP",
    "Art Department":     "PRODUCTION/SHOOTING EXP",
    "Catering":           "PRODUCTION/SHOOTING EXP",
    "Transport & Fuel":   "PRODUCTION/SHOOTING EXP",
    "Costume & Makeup":   "PRODUCTION/SHOOTING EXP",
    "Sound":              "PRODUCTION/SHOOTING EXP",
    "VFX":                "POST PRODUCTION",
    "Post Production":    "POST PRODUCTION",
    "Script":             "PRE PRODUCTION & TECHNICIANS",
    "Talent":             "ARTISTE",
    "Direction":          "PRE PRODUCTION & TECHNICIANS",
    "Miscellaneous":      "PRE PRODUCTION & TECHNICIANS",
}

# (head, sub_head, description, vendor_party, budgeted_amount)
# Heads + subs MUST match what the entries use (exact string match for paid attribution).
TMB_LINES = [
    # ---- Pre Production -------------------------------------------------
    ("Script",           "Story & Rights",            "Story rights acquisition + screenplay",             "K. Balachander Rights",   Decimal("2000000")),
    ("Script",           "Story & Rights",            "Remake rights - Tamil original",                    "",                        Decimal("500000")),
    ("Direction",        "Director Package",           "Director fee - package deal (30L)",                 "Selvam Ragavan",          Decimal("3000000")),
    ("Direction",        "Assistant Directors",        "3 ADs + PA - full schedule",                        "",                        Decimal("600000")),
    ("Talent",           "Lead Actor",                 "Male lead - consolidated package",                  "Aravind Krishnaswamy",    Decimal("5000000")),
    ("Talent",           "Lead Actress",               "Female lead - consolidated package",                "Nithya Chandran",         Decimal("3500000")),
    ("Talent",           "Supporting Cast",            "3 main supporting characters - packages",           "",                        Decimal("1500000")),

    # ---- Running Process ------------------------------------------------
    # Camera & Lighting (matches entry budget lines)
    ("Camera & Lighting", "Camera Equipment",         "ARRI Alexa Mini LF - 30-day package",               "ARRI India Pvt Ltd",     Decimal("1500000")),
    ("Camera & Lighting", "Camera Equipment",         "Drone - DJI Inspire 2 + pilot",                     "Drone Cinematic India",  Decimal("450000")),
    ("Camera & Lighting", "Lighting & Grip",          "LED lighting package + grip",                        "",                       Decimal("600000")),

    # Art Department
    ("Art Department",   "Set Construction",          "Temple interior set - Stage 4",                     "Sivaji Art Works",        Decimal("2500000")),
    ("Art Department",   "Set Dressing",              "Outdoor props - vintage village dressing",          "Rajan Props House",       Decimal("500000")),

    # Catering
    ("Catering",         "Unit Lunch",                "Unit catering - Chennai schedule (45 shoot days)",  "Raj Catering Services",   Decimal("2000000")),

    # Transport
    ("Transport & Fuel", "Vehicle Hire",              "40 production vehicles + fuel",                     "Vijay Transport Co.",     Decimal("1800000")),

    # Costume & Makeup
    ("Costume & Makeup", "Lead Cast Costumes",        "Lead actor - 8 costume changes",                    "Priya Costume House",     Decimal("800000")),
    ("Costume & Makeup", "Supporting Cast",           "Supporting + junior artists",                        "",                       Decimal("1200000")),

    # Sound
    ("Sound",            "Production Sound",          "Boom + sound mixer + equipment (45 days)",          "DI Sound Mix Studio",     Decimal("1000000")),

    # ---- Post Production ------------------------------------------------
    ("VFX",              "Pre-Production VFX",        "Pre-vis, crowd sim, storyboard renders",            "Sundar VFX Studio",       Decimal("4000000")),
    ("Post Production",  "DI & Colour",               "DI grade, colour correction, 5.1 mix",              "Chennai Post Labs",       Decimal("3500000")),
]


async def seed():
    async with AsyncSessionLocal() as db:

        # -- Find project -------------------------------------------------
        project = (await db.execute(
            select(Project).where(Project.code == PROJECT_CODE)
        )).scalar_one_or_none()
        if not project:
            print(f"Project {PROJECT_CODE} not found. Run seed_movie_data.py first.")
            return

        # -- Guard --------------------------------------------------------
        existing_count = (await db.execute(
            select(TotalMovieBudgetLine)
            .where(TotalMovieBudgetLine.project_id == project.id)
            .where(TotalMovieBudgetLine.deleted_at.is_(None))
        )).scalars().all()
        if existing_count:
            print(f"TMB lines already exist for {PROJECT_CODE} ({len(existing_count)} lines) -- skipping.")
            return

        # -- Get accountant user ------------------------------------------
        accountant = (await db.execute(
            select(User).where(User.email == "karthik.accountant@lorvenaistudio.com")
        )).scalar_one_or_none()
        if not accountant:
            user_result = await db.execute(select(User).limit(1))
            accountant = user_result.scalar_one()
        print(f"Creating TMB lines as: {accountant.name}")

        # -- Update project custom_taxonomy to map our heads to phases -----
        existing_taxonomy = project.custom_taxonomy or {}
        existing_taxonomy["head_phases"] = HEAD_PHASES
        existing_taxonomy["head_groups"] = HEAD_GROUPS
        project.custom_taxonomy = existing_taxonomy

        from sqlalchemy.orm.attributes import flag_modified
        flag_modified(project, "custom_taxonomy")

        print(f"\nUpdated custom_taxonomy with {len(HEAD_PHASES)} head_phases entries")

        # -- Insert TMB lines ---------------------------------------------
        print(f"\nCreating {len(TMB_LINES)} TMB lines:")
        total_budgeted = Decimal("0")
        for head, sub, desc, vendor, budgeted in TMB_LINES:
            line = TotalMovieBudgetLine(
                project_id=project.id,
                head_of_expense=head,
                sub_head_of_expense=sub,
                description=desc,
                vendor_party=vendor,
                budgeted_amount=budgeted,
                created_by_id=accountant.id,
            )
            db.add(line)
            total_budgeted += budgeted
            print(f"  {head:20s}  {sub:30s}  Rs.{budgeted:>12,.0f}  {('/ ' + vendor) if vendor else ''}")

        await db.commit()

        print(f"\nDone.")
        print(f"  Total budgeted across {len(TMB_LINES)} lines : Rs.{total_budgeted:,.0f}")
        print(f"  Phases covered:")
        print(f"    Pre Production  : Script, Direction, Talent")
        print(f"    Running Process : Camera, Art, Catering, Transport, Costume, Sound")
        print(f"    Post Production : VFX, Post Production")
        print(f"\nRefresh the Budget Breakdown page to see the data.")


if __name__ == "__main__":
    asyncio.run(seed())
