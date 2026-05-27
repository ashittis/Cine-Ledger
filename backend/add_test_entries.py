"""
Add test entries for May 16 and May 17, 2026 to existing projects.
Entries are created with pending/under_review status to preserve total_spent.

Run from backend/ with:
    python add_test_entries.py
"""
import asyncio
from datetime import date
from decimal import Decimal
from app.database import AsyncSessionLocal
from app.models.entry import Entry, EntryStatus, PaymentMode
from app.models.project import Project
from app.models.user import User
from sqlalchemy import select, func

# ── Test data templates ────────────────────────────────────────────────────
ENTRIES_DAY1 = [  # May 16
    dict(vendor="Raj Catering Services",    category="Catering / Unit Lunch",     department="Catering",           description="Unit lunch for 120 crew members — outdoor schedule day 3",    amount=48000,  gst_pct=5,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Vijay Transport Co.",       category="Transport & Fuel",          department="Transport",          description="15 vehicles fuel + driver charges for location shift",         amount=32500,  gst_pct=0,  tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
    dict(vendor="Rajan Camera Rentals",      category="Camera & Lighting",         department="Camera",             description="Additional LED lights rental — night shoot setup",              amount=85000,  gst_pct=18, tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Sri Art Supplies",          category="Art Department",            department="Art Department",     description="Set construction materials — interior temple set",              amount=62000,  gst_pct=18, tds_pct=0, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
    dict(vendor="Priya Costume House",       category="Costume & Makeup",          department="Costume & Makeup",   description="Lead actor costume — 3 outfit changes",                        amount=27500,  gst_pct=5,  tds_pct=0, mode=PaymentMode.UPI,            status=EntryStatus.PENDING),
    dict(vendor="Chennai Sound Studio",      category="Sound",                     department="Sound",              description="Boom operator + sound mixer daily charges",                   amount=18000,  gst_pct=18, tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Local Line Productions",    category="Local Line Production Services", department="Production",   description="Local production house coordination charges",                  amount=55000,  gst_pct=18, tds_pct=10,mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
    dict(vendor="Hardware Depot",            category="Hardware Material Purchase", department="General",          description="Grip equipment — c-stands, sandbags, clamps",                 amount=12800,  gst_pct=18, tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.PENDING),
]

ENTRIES_DAY2 = [  # May 17
    dict(vendor="Madhurai Location Owner",   category="Location",                  department="Production",         description="Farm house location rent for 2 days — rural scenes",           amount=120000, gst_pct=0,  tds_pct=10,mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Raj Catering Services",     category="Catering / Unit Lunch",     department="Catering",           description="Unit lunch + evening snacks — 130 crew",                      amount=52000,  gst_pct=5,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.PENDING),
    dict(vendor="Sundar VFX Studio",         category="VFX",                       department="VFX",                description="Pre-vis render charges — action sequence storyboard",          amount=75000,  gst_pct=18, tds_pct=10,mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
    dict(vendor="Tempo Hire Agency",         category="Tempo Hire",                department="Transport",          description="3 mini trucks for equipment transport",                       amount=21000,  gst_pct=0,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Rajan Camera Rentals",      category="Camera & Lighting",         department="Camera",             description="Drone camera + pilot charges — aerial village shots",         amount=95000,  gst_pct=18, tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Director Expenses",         category="Miscellaneous",             department="Direction",          description="Director petty cash — miscellaneous on-set requirements",    amount=8500,   gst_pct=0,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.PENDING),
    dict(vendor="Priya Costume House",       category="Costume & Makeup",          department="Costume & Makeup",   description="Supporting cast costumes — village crowd scenes (30 pax)",   amount=34000,  gst_pct=5,  tds_pct=0, mode=PaymentMode.UPI,            status=EntryStatus.PENDING),
]

# Second project gets slightly different entries
ENTRIES_DAY1_P2 = [
    dict(vendor="Mumbai Equipment Rentals",  category="Camera & Lighting",         department="Camera",             description="Full camera package rental — RED cinema camera + lenses",     amount=145000, gst_pct=18, tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Deluxe Catering",           category="Catering / Unit Lunch",     department="Catering",           description="Lunch + breakfast for 80 crew members",                       amount=38400,  gst_pct=5,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.PENDING),
    dict(vendor="Ashok Transport Services",  category="Transport & Fuel",          department="Transport",          description="Star cast vanity vans — 4 vehicles daily charge",             amount=64000,  gst_pct=0,  tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
    dict(vendor="Fashion House Mumbai",      category="Costume & Makeup",          department="Costume & Makeup",   description="Lead actress wardrobe — 5 designer outfits",                  amount=210000, gst_pct=5,  tds_pct=0, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Star Art Works",            category="Art Department",            department="Art Department",     description="Studio set construction — office backdrop",                   amount=87500,  gst_pct=18, tds_pct=0, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
    dict(vendor="DI Sound Mix Studio",       category="Sound",                     department="Sound",              description="Production sound team + equipment",                           amount=42000,  gst_pct=18, tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
]

ENTRIES_DAY2_P2 = [
    dict(vendor="Vizag Location Services",   category="Location",                  department="Production",         description="Beach location permit + security charges",                   amount=55000,  gst_pct=0,  tds_pct=10,mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Mumbai Equipment Rentals",  category="Camera & Lighting",         department="Camera",             description="Underwater housing + waterproof gear rental",                 amount=78000,  gst_pct=18, tds_pct=2, mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.PENDING),
    dict(vendor="Deluxe Catering",           category="Catering / Unit Lunch",     department="Catering",           description="Beach shoot lunch — special dietary requirements",            amount=41600,  gst_pct=5,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.PENDING),
    dict(vendor="Post Production Labs",      category="Post Production",           department="Post Production",    description="DI grade session — 4 hours colour correction",               amount=120000, gst_pct=18, tds_pct=10,mode=PaymentMode.BANK_TRANSFER,  status=EntryStatus.UNDER_REVIEW),
    dict(vendor="Ashok Transport Services",  category="Transport & Fuel",          department="Transport",          description="Fuel reimbursement + driver overtime",                        amount=18500,  gst_pct=0,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.PENDING),
    dict(vendor="Misc Petty Cash",           category="Miscellaneous",             department="General",            description="Miscellaneous on-set requirements — Day 2",                  amount=6200,   gst_pct=0,  tds_pct=0, mode=PaymentMode.CASH,           status=EntryStatus.PENDING),
]


async def add_entries():
    async with AsyncSessionLocal() as db:
        # ── Get projects ──────────────────────────────────────────────────
        result = await db.execute(select(Project).where(Project.is_active == True))
        projects = result.scalars().all()
        if not projects:
            print("No active projects found. Run seed.py first.")
            return
        print(f"Found {len(projects)} project(s):")
        for p in projects:
            print(f"  [{p.code}] {p.name}")

        # ── Get admin/creator user ────────────────────────────────────────
        user_result = await db.execute(select(User).limit(1))
        creator = user_result.scalar_one_or_none()
        if not creator:
            print("No users found. Run seed.py first.")
            return
        print(f"Creating entries as: {creator.name} ({creator.email})")

        # ── Per-project entry number offset ──────────────────────────────
        async def next_entry_num(project_id: str) -> int:
            res = await db.execute(
                select(func.max(Entry.entry_number)).where(Entry.project_id == project_id)
            )
            current_max = res.scalar() or 0
            return current_max + 1

        total_added = 0

        for i, proj in enumerate(projects):
            # Pick template data for this project
            if i == 0:
                day1_templates = ENTRIES_DAY1
                day2_templates = ENTRIES_DAY2
            else:
                day1_templates = ENTRIES_DAY1_P2
                day2_templates = ENTRIES_DAY2_P2

            entry_num = await next_entry_num(proj.id)

            for entry_date, templates in [
                (date(2026, 5, 16), day1_templates),
                (date(2026, 5, 17), day2_templates),
            ]:
                for t in templates:
                    amt      = Decimal(str(t["amount"]))
                    gst      = (amt * Decimal(str(t["gst_pct"])) / 100).quantize(Decimal("0.01"))
                    tds      = (amt * Decimal(str(t["tds_pct"])) / 100).quantize(Decimal("0.01"))

                    entry = Entry(
                        entry_number        = entry_num,
                        project_id          = proj.id,
                        entry_date          = entry_date,
                        vendor_name         = t["vendor"],
                        category            = t["category"],
                        department          = t["department"],
                        description         = t["description"],
                        budget_allocated    = amt,
                        total_bill_amount   = amt,
                        advance_paid        = Decimal("0"),
                        amount_to_be_paid   = amt,
                        gst_amount          = gst,
                        tds_amount          = tds,
                        payment_mode        = t["mode"],
                        status              = t["status"],
                        created_by_id       = creator.id,
                        has_bill_copy       = True,
                        has_aadhar_gst_copy = False,
                    )
                    db.add(entry)
                    entry_num += 1
                    total_added += 1

        await db.commit()
        print(f"\n✓ Added {total_added} entries across {len(projects)} project(s) for May 16 & 17, 2026")
        print("  Status: pending / under_review  →  total_spent unchanged\n")


if __name__ == "__main__":
    asyncio.run(add_entries())
