"""
Comprehensive local seed: one movie project with realistic entries, budget
breakdown, and payment requisitions at different lifecycle stages.

Run from backend/ with venv active:
    venv/Scripts/python.exe seed_movie_data.py

What it creates
---------------------------------------------
  Project  : Vaanam Kaathirukku  (code VK-01, budget ---15 Cr)
  Users    : one per role in the 7-step PR chain
  Budget   : 12 budget lines across key expense heads
  Entries  : 14 entries across June 1-12, 2026 (mixed statuses)
  PRs      : PR-001 PAID  (camera + art --- fully released)
             PR-002 IN_APPROVAL  (catering + transport --- at step 3/Accounts Team)
             PR-003 DRAFT (VFX + location --- not yet raised)

Safe to re-run --- exits early if VK-01 already exists.
"""
import asyncio
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import select, func

from app.database import AsyncSessionLocal
from app.models.budget_line import BudgetLine
from app.models.entry import Entry, EntryStatus, PaymentMode
from app.models.payment_batch import PaymentBatch
from app.models.payment_release import PaymentRelease
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus
from app.models.pr_approval_step import PRApprovalStep, PRStepStatus
from app.models.project import Project
from app.models.user import InviteStatus, ProjectAssignment, Role, User
from app.services.auth_service import hash_password

# ------ Seed constants ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

PROJECT_CODE = "VK-01"
DEFAULT_PASSWORD = "Lorven@2024"

USERS = [
    dict(name="Karthik Rajan",   email="karthik.accountant@lorvenaistudio.com", role=Role.ACCOUNTANT),
    dict(name="Meena Suresh",    email="meena.audit@lorvenaistudio.com",         role=Role.AUDIT),
    dict(name="Rajesh Kumar",    email="rajesh.ep@lorvenaistudio.com",           role=Role.EXECUTIVE_PRODUCER),
    dict(name="Priya Accounts",  email="priya.accounts@lorvenaistudio.com",      role=Role.ACCOUNTS_TEAM),
    dict(name="Venkat FC",       email="venkat.fc@lorvenaistudio.com",           role=Role.FINANCE_CONTROLLER),
    dict(name="Sundar CEO",      email="sundar.ceo@lorvenaistudio.com",          role=Role.CEO),
    dict(name="Anand Producer",  email="anand.producer@lorvenaistudio.com",      role=Role.PRODUCER),
]

BUDGET_LINES = [
    # (head, sub_head, particular, location, unit, qty, rate, budgeted)
    ("Camera & Lighting",   "Camera Equipment",     "Main Camera Package --- ARRI Alexa Mini LF",  None,      "package", 1, 1, Decimal("1500000")),
    ("Camera & Lighting",   "Camera Equipment",     "Drone --- DJI Inspire 2 + Pilot",             None,      "days",   15, 1, Decimal("450000")),
    ("Camera & Lighting",   "Lighting & Grip",      "LED Lighting Package",                      None,      "days",   30, 1, Decimal("600000")),
    ("Art Department",      "Set Construction",     "Temple Interior Set --- Studio",              None,      "set",     1, 1, Decimal("2500000")),
    ("Art Department",      "Set Dressing",         "Props & Dressing --- Outdoor Scenes",         None,      "lump",    1, 1, Decimal("500000")),
    ("Catering",            "Unit Lunch",           "Unit Catering --- Chennai Schedule",          "Chennai", "person-days", 130, 40, Decimal("2000000")),
    ("Transport & Fuel",    "Vehicle Hire",         "Production Vehicles --- 40 vehicles",         None,      "days",   45, 1, Decimal("1800000")),
    ("Costume & Makeup",    "Lead Cast Costumes",   "Lead Actor --- 8 costume changes",            None,      "set",     1, 1, Decimal("800000")),
    ("Costume & Makeup",    "Supporting Cast",      "Supporting & Junior Artists",               None,      "lump",    1, 1, Decimal("1200000")),
    ("Sound",               "Production Sound",     "Boom + Sound Mixer + Equipment",            None,      "days",   45, 1, Decimal("1000000")),
    ("VFX",                 "Pre-Production VFX",   "Pre-Vis & Storyboard Renders",              None,      "package", 1, 1, Decimal("4000000")),
    ("Post Production",     "DI & Colour",          "DI Grade, Colour Correction, Mix",          None,      "package", 1, 1, Decimal("3500000")),
]

# Each entry: (entry_date, vendor, category, department, description, amount, gst%, tds%, mode, head, particular_idx)
# particular_idx refers to BUDGET_LINES list index (0-based)
RAW_ENTRIES = [
    # ------ PR-001 line items (will be PAID) ---------------------------------------------------------------------------------------------------------------
    (date(2026, 6, 1), "ARRI India Pvt Ltd",       "Camera & Lighting", "Camera",        "ARRI Alexa Mini LF --- 30-day rental package",          Decimal("1200000"), 18, 2,  PaymentMode.BANK_TRANSFER, 0),
    (date(2026, 6, 1), "Drone Cinematic India",    "Camera & Lighting", "Camera",        "DJI Inspire 2 + pilot --- 3 days aerial shoot",         Decimal("90000"),   18, 2,  PaymentMode.BANK_TRANSFER, 1),
    (date(2026, 6, 2), "Sivaji Art Works",         "Art Department",    "Art Department","Temple interior set --- Stage 4, Kodambakkam",           Decimal("1800000"), 18, 0,  PaymentMode.BANK_TRANSFER, 3),
    (date(2026, 6, 2), "Rajan Props House",        "Art Department",    "Art Department","Outdoor scene props --- vintage village dressing",       Decimal("220000"),  12, 0,  PaymentMode.BANK_TRANSFER, 4),

    # ------ PR-002 line items (will be IN_APPROVAL) ---------------------------------------------------------------------------------------------
    (date(2026, 6, 5), "Raj Catering Services",    "Catering",          "Catering",      "Unit lunch --- 130 crew, Chennai schedule Day 1",        Decimal("52000"),    5, 0,  PaymentMode.CASH,           5),
    (date(2026, 6, 5), "Raj Catering Services",    "Catering",          "Catering",      "Unit lunch + evening snacks --- Day 2",                  Decimal("58500"),    5, 0,  PaymentMode.CASH,           5),
    (date(2026, 6, 6), "Vijay Transport Co.",      "Transport & Fuel",  "Transport",     "Production vehicles Day 1 --- 40 vehicles fuel + driver",Decimal("85000"),    0, 2,  PaymentMode.BANK_TRANSFER,  6),
    (date(2026, 6, 6), "Vijay Transport Co.",      "Transport & Fuel",  "Transport",     "Star cast vanity vans --- 4 vehicles daily charge",      Decimal("64000"),    0, 2,  PaymentMode.BANK_TRANSFER,  6),

    # ------ PR-003 line items (will be DRAFT) ---------------------------------------------------------------------------------------------------------------
    (date(2026, 6, 9),  "Sundar VFX Studio",       "VFX",               "VFX",           "Pre-vis render --- action sequence storyboard (50%)",    Decimal("1500000"), 18, 10, PaymentMode.BANK_TRANSFER, 10),
    (date(2026, 6, 9),  "Sundar VFX Studio",       "VFX",               "VFX",           "Pre-vis cleanup --- crowd simulation renders",           Decimal("800000"),  18, 10, PaymentMode.BANK_TRANSFER, 10),

    # ------ Standalone pending entries (not yet in any PR) ------------------------------------------------------------------------
    (date(2026, 6, 10), "Priya Costume House",     "Costume & Makeup",  "Costume",       "Lead actor --- 8 costume changes, designer outfits",     Decimal("650000"),   5, 0,  PaymentMode.BANK_TRANSFER,  7),
    (date(2026, 6, 11), "DI Sound Mix Studio",     "Sound",             "Sound",         "Production sound team + equipment --- Week 1",           Decimal("180000"),  18, 2,  PaymentMode.BANK_TRANSFER,  9),
    (date(2026, 6, 12), "Chennai Post Labs",       "Post Production",   "Post",          "DI grade session --- 4 hrs colour correction",           Decimal("350000"),  18, 10, PaymentMode.BANK_TRANSFER, 11),
    (date(2026, 6, 12), "Director Expenses",       "Miscellaneous",     "Direction",     "Director petty cash --- on-set requirements",            Decimal("15000"),    0, 0,  PaymentMode.CASH,          10),  # using vfx head as fallback
]

# ------ Helpers ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

def calc_gst(amount: Decimal, rate: int) -> Decimal:
    return (amount * Decimal(str(rate)) / 100).quantize(Decimal("0.01"))


async def get_or_create_user(db, u: dict) -> User:
    res = await db.execute(select(User).where(User.email == u["email"]))
    existing = res.scalar_one_or_none()
    if existing:
        return existing
    user = User(
        name=u["name"],
        email=u["email"],
        password_hash=hash_password(DEFAULT_PASSWORD),
        role=u["role"],
        invite_status=InviteStatus.ACCEPTED,
        is_active=True,
    )
    db.add(user)
    await db.flush()
    return user


async def next_entry_num(db, project_id: str) -> int:
    res = await db.execute(
        select(func.max(Entry.entry_number)).where(Entry.project_id == project_id)
    )
    return (res.scalar() or 0) + 1


# ------ Main seed ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

async def seed():
    async with AsyncSessionLocal() as db:

        # ------ Guard ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
        existing = (await db.execute(
            select(Project).where(Project.code == PROJECT_CODE)
        )).scalar_one_or_none()
        if existing:
            print(f"Project {PROJECT_CODE} already exists --- skipping seed.")
            return

        print("------ Creating users ---------------------------------------------------------------------------------------------------------------------")
        role_map: dict[Role, User] = {}
        for u in USERS:
            user = await get_or_create_user(db, u)
            role_map[u["role"]] = user
            print(f"  [{u['role'].value:20s}] {u['name']:20s}  ({u['email']})")

        # ------ Project ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
        print("\n------ Creating project ---------------------------------------------------------------------------------------------------------------")
        project = Project(
            name="Vaanam Kaathirukku",
            code=PROJECT_CODE,
            regulation_number=1142,
            budget_total=Decimal("15000000"),
            production_house_name="Lorven Productions",
            accountant_email=role_map[Role.ACCOUNTANT].email,
            is_active=True,
            next_payment_req_no=1,
            custom_taxonomy={
                "heads": [
                    "Camera & Lighting", "Art Department", "Catering",
                    "Transport & Fuel", "Costume & Makeup", "Sound",
                    "VFX", "Post Production", "Location", "Miscellaneous",
                ],
                "subheads": {},
            },
            locations=[
                {"name": "Chennai", "shoot_days": 25, "light_days": 5, "travel_days": 2, "break_days": 3},
                {"name": "Ooty",    "shoot_days": 10, "light_days": 2, "travel_days": 2, "break_days": 1},
                {"name": "Madurai", "shoot_days": 8,  "light_days": 2, "travel_days": 2, "break_days": 1},
            ],
        )
        db.add(project)
        await db.flush()
        print(f"  Project: {project.name}  [{project.code}]  Budget: ---{project.budget_total:,.0f}")

        # ------ Assign all users to project ---------------------------------------------------------------------------------------------------------------------
        for user in role_map.values():
            db.add(ProjectAssignment(user_id=user.id, project_id=project.id))
        await db.flush()

        # ------ Budget lines ------------------------------------------------------------------------------------------------------------------------------------------------------------------
        print("\n------ Creating budget lines ------------------------------------------------------------------------------------------------")
        budget_line_objs: list[BudgetLine] = []
        accountant = role_map[Role.ACCOUNTANT]
        for idx, (head, sub, particular, location, unit, qty, rate_dummy, budgeted) in enumerate(BUDGET_LINES):
            bl = BudgetLine(
                project_id=project.id,
                code=f"VK{idx+1:03d}",
                head_of_expense=head,
                sub_head_of_expense=sub,
                particular_name=particular,
                location=location,
                unit=unit,
                no_of_units=Decimal(str(qty)),
                budgeted_amount=budgeted,
                created_by_id=accountant.id,
            )
            db.add(bl)
            budget_line_objs.append(bl)
            print(f"  {bl.code}  {head[:25]:25s}  {particular[:40]:40s}  ---{budgeted:>12,.0f}")
        await db.flush()

        # ------ Entries ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
        print("\n------ Creating entries ---------------------------------------------------------------------------------------------------------------")
        entry_num = await next_entry_num(db, project.id)
        all_entries: list[Entry] = []

        for row in RAW_ENTRIES:
            edate, vendor, category, dept, desc, amount, gst_pct, tds_pct, mode, bl_idx = row
            gst = calc_gst(amount, gst_pct)
            tds = calc_gst(amount, tds_pct)

            entry = Entry(
                entry_number=entry_num,
                project_id=project.id,
                entry_date=edate,
                vendor_name=vendor,
                category=category,
                department=dept,
                description=desc,
                head_of_expense=budget_line_objs[bl_idx].head_of_expense,
                sub_head_of_expense=budget_line_objs[bl_idx].sub_head_of_expense,
                particular_name=budget_line_objs[bl_idx].particular_name,
                budget_line_id=budget_line_objs[bl_idx].id,
                budget_allocated=amount,
                total_bill_amount=amount,
                advance_paid=Decimal("0"),
                amount_to_be_paid=amount,
                balance_amt_payable=amount,
                gst_amount=gst,
                tds_amount=tds,
                payment_mode=mode,
                status=EntryStatus.APPROVED,      # will be overridden below
                has_bill_copy=True,
                has_aadhar_gst_copy=(tds_pct > 0),
                created_by_id=accountant.id,
            )
            db.add(entry)
            all_entries.append(entry)
            entry_num += 1

        await db.flush()

        # Group entries by PR slot
        pr1_entries = all_entries[0:4]   # PAID
        pr2_entries = all_entries[4:8]   # IN_APPROVAL
        pr3_entries = all_entries[8:10]  # DRAFT
        loose_entries = all_entries[10:] # standalone PENDING

        # ------ PR-001  (PAID --- camera + art) ---------------------------------------------------------------------------------------------------------------
        print("\n------ Creating PR-001 (PAID) ---------------------------------------------------------------------------------------------")
        pr1_no = project.next_payment_req_no
        project.next_payment_req_no += 1

        pr1_total = sum(e.amount_to_be_paid for e in pr1_entries)
        pr1 = PaymentRequisition(
            project_id=project.id,
            pr_no=pr1_no,
            pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id,
            status=PRStatus.PAID,
            title="Camera Package + Art Set Construction --- June Week 1",
            note="Initial camera rental and temple set construction payment for first schedule.",
            raised_at=datetime(2026, 6, 3, 10, 0),
            approved_at=datetime(2026, 6, 4, 15, 30),
            paid_at=datetime(2026, 6, 7, 11, 0),
            paid_by_id=role_map[Role.ACCOUNTS_TEAM].id,
        )
        db.add(pr1)
        await db.flush()

        # Full approval chain --- all steps APPROVED
        pr_chain_roles = [
            Role.ACCOUNTANT, Role.AUDIT, Role.EXECUTIVE_PRODUCER,
            Role.ACCOUNTS_TEAM, Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER,
        ]
        approve_times = [
            datetime(2026, 6, 3, 10, 0),
            datetime(2026, 6, 3, 14, 0),
            datetime(2026, 6, 3, 17, 30),
            datetime(2026, 6, 4, 9, 0),
            datetime(2026, 6, 4, 11, 0),
            datetime(2026, 6, 4, 13, 30),
            datetime(2026, 6, 4, 15, 30),
        ]
        for idx, role in enumerate(pr_chain_roles):
            approver = role_map.get(role, accountant)
            db.add(PRApprovalStep(
                pr_id=pr1.id,
                step_order=idx,
                role=role,
                status=PRStepStatus.APPROVED,
                approver_id=approver.id,
                decided_at=approve_times[idx],
                note="Approved" if idx > 0 else "Raised by preparer",
            ))

        # Payment batch for the released entries
        batch = PaymentBatch(
            project_id=project.id,
            note="PR-001 batch release --- camera & art",
            created_by_id=role_map[Role.ACCOUNTS_TEAM].id,
            released_at=datetime(2026, 6, 7, 11, 30),
        )
        db.add(batch)
        await db.flush()

        for entry in pr1_entries:
            entry.status = EntryStatus.PAYMENT_RELEASED
            entry.payment_req_id = pr1.id
            entry.payment_req_no = pr1_no
            entry.released_amount = entry.amount_to_be_paid
            entry.payment_batch_id = batch.id

            db.add(PaymentRelease(
                pr_id=pr1.id,
                entry_id=entry.id,
                amount=entry.amount_to_be_paid,
                mode=entry.payment_mode,
                reference_no=f"NEFT{entry.entry_number:04d}",
                note="Released via PR-001",
                released_at=datetime(2026, 6, 7, 11, 30),
                released_by_id=role_map[Role.ACCOUNTS_TEAM].id,
            ))

        print(f"  PR-{pr1_no:03d}  PAID  {len(pr1_entries)} entries  ---{pr1_total:,.0f}")

        # ------ PR-002  (IN_APPROVAL --- catering + transport) ------------------------------------------------------------------
        print("\n------ Creating PR-002 (IN_APPROVAL at step 3) ------------------------------------------")
        pr2_no = project.next_payment_req_no
        project.next_payment_req_no += 1

        pr2_total = sum(e.amount_to_be_paid for e in pr2_entries)
        pr2 = PaymentRequisition(
            project_id=project.id,
            pr_no=pr2_no,
            pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id,
            status=PRStatus.IN_APPROVAL,
            title="Unit Catering + Transport --- June Week 2",
            note="Catering and vehicle charges for Chennai schedule days 5-6.",
            raised_at=datetime(2026, 6, 8, 9, 0),
        )
        db.add(pr2)
        await db.flush()

        # Steps 0-2 APPROVED, step 3 onward PENDING
        pr2_approval_times = [
            datetime(2026, 6, 8, 9, 0),
            datetime(2026, 6, 8, 12, 0),
            datetime(2026, 6, 9, 10, 0),
        ]
        for idx, role in enumerate(pr_chain_roles):
            if idx < 3:
                db.add(PRApprovalStep(
                    pr_id=pr2.id,
                    step_order=idx,
                    role=role,
                    status=PRStepStatus.APPROVED,
                    approver_id=role_map.get(role, accountant).id,
                    decided_at=pr2_approval_times[idx],
                    note="Approved" if idx > 0 else "Raised by preparer",
                ))
            else:
                db.add(PRApprovalStep(
                    pr_id=pr2.id,
                    step_order=idx,
                    role=role,
                    status=PRStepStatus.PENDING,
                ))

        for entry in pr2_entries:
            entry.status = EntryStatus.APPROVED
            entry.payment_req_id = pr2.id
            entry.payment_req_no = pr2_no

        print(f"  PR-{pr2_no:03d}  IN_APPROVAL (step 3 / Accounts Team pending)  {len(pr2_entries)} entries  ---{pr2_total:,.0f}")

        # ------ PR-003  (DRAFT --- VFX) ---------------------------------------------------------------------------------------------------------------------------------------
        print("\n------ Creating PR-003 (DRAFT) ---------------------------------------------------------------------------------------------")
        pr3_no = project.next_payment_req_no
        project.next_payment_req_no += 1

        pr3_total = sum(e.amount_to_be_paid for e in pr3_entries)
        pr3 = PaymentRequisition(
            project_id=project.id,
            pr_no=pr3_no,
            pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id,
            status=PRStatus.DRAFT,
            title="VFX Pre-Vis --- Sundar VFX Studio (50% milestone)",
            note="First installment for VFX pre-visualisation package.",
        )
        db.add(pr3)
        await db.flush()

        for entry in pr3_entries:
            entry.status = EntryStatus.UNDER_REVIEW
            entry.payment_req_id = pr3.id
            entry.payment_req_no = pr3_no

        print(f"  PR-{pr3_no:03d}  DRAFT  {len(pr3_entries)} entries  ---{pr3_total:,.0f}")

        # ------ Loose entries --- PENDING / UNDER_REVIEW ------------------------------------------------------------------------------------
        statuses = [EntryStatus.APPROVED, EntryStatus.UNDER_REVIEW, EntryStatus.PENDING, EntryStatus.PENDING]
        for entry, status in zip(loose_entries, statuses):
            entry.status = status

        # ------ Commit ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
        await db.commit()

        print("\n---------------------------------------------------------------------------------------------------------------------------------------------------------------------------")
        print(f"  Project   : {project.name}  [{project.code}]")
        print(f"  Budget    : ---{project.budget_total:>14,.0f}")
        print(f"  Users     : {len(USERS)}")
        print(f"  Entries   : {len(all_entries)}")
        print(f"  Budget lines : {len(budget_line_objs)}")
        print(f"  PRs       : 3  (1 PAID, 1 IN_APPROVAL, 1 DRAFT)")
        print("\n  Login credentials (all roles):")
        for u in USERS:
            print(f"    {u['email']:45s}  pw: {DEFAULT_PASSWORD}")
        print("\n  Done.\n")


if __name__ == "__main__":
    asyncio.run(seed())

