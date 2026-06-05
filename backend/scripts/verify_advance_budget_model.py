"""Verify the advance / float model under the v4 follow-up (Plane separation).

The model:
  • ADVANCE PRs are authorization paperwork. When AT releases cash via a
    FundRelease tied to a paid ADVANCE PR, the Accountant's float (Plane B)
    goes UP. The movie budget (Plane A) is NOT touched — the advance is a
    HO→Accountant cash transfer, not a budget hit yet.
  • The Accountant's cash spends from the float (non-PR CASH-mode entries)
    drain the float but do NOT reduce the budget. They appear in the
    budget-breakdown view as an informational "float spends" column.
  • The budget is reduced ONLY when a VENDOR_PAYMENT PR's line items are
    paid (AT marks the PR PAID).

Scenarios (rolled back at the end):
  1. Initial state: budget = 0, float = 0
  2. ADVANCE PR raised → chain to PAID → AT records the FundRelease →
     float UP by ₹100k; budget STILL 0
  3. Accountant logs two cash spends (₹40k props + ₹30k catering) →
     float DOWN by ₹70k; budget still 0; spends visible in budget-breakdown
  4. Separate VENDOR_PAYMENT PR with a ₹20k CASH line item → walk chain →
     mark PAID → budget UP by ₹20k; float UNCHANGED (PR line items don't
     touch float)
"""
import asyncio
import sys
from datetime import date, datetime
from decimal import Decimal
import uuid, time
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

import sys as _sys, os as _os
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))

try:
    sys.stdout.reconfigure(encoding="utf-8")
except (AttributeError, OSError):
    pass

from app.database import AsyncSessionLocal  # noqa: E402
from app.models.user import User, Role, ProjectAssignment  # noqa: E402
from app.models.project import Project  # noqa: E402
from app.models.entry import Entry, EntryStatus, PaymentMode  # noqa: E402
from app.models.fund_release import FundRelease, FundDirection  # noqa: E402
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus  # noqa: E402
from app.services import pr_chain  # noqa: E402
from app.services.entry_math import entry_spend_amount_expr  # noqa: E402
from app.services.cash_math import cash_spent_amount_expr  # noqa: E402


GREEN = "\033[92m"; RED = "\033[91m"; DIM = "\033[2m"; RESET = "\033[0m"
def ok(msg): print(f"  {GREEN}✓{RESET} {msg}")
def fail(msg):
    print(f"  {RED}✗ {msg}{RESET}"); sys.exit(1)
def section(msg): print(f"\n{msg}")


async def _ensure(db: AsyncSession, role: Role) -> User:
    u = (await db.execute(
        select(User).where(User.role == role).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()
    if u: return u
    new = User(
        id=str(uuid.uuid4()), name=f"Test-{role.value}",
        email=f"test-{role.value}-{int(datetime.utcnow().timestamp() * 1000)}@local",
        password_hash="x", role=role, is_active=True,
    )
    db.add(new); await db.flush()
    return new


async def _budget(db, project_id) -> Decimal:
    v = (await db.execute(
        select(func.coalesce(func.sum(entry_spend_amount_expr()), 0))
        .where(Entry.project_id == project_id).where(Entry.deleted_at.is_(None))
    )).scalar()
    return Decimal(str(v or 0))


async def _float_drain(db, project_id) -> Decimal:
    v = (await db.execute(
        select(func.coalesce(func.sum(cash_spent_amount_expr()), 0))
        .where(Entry.project_id == project_id).where(Entry.deleted_at.is_(None))
    )).scalar()
    return Decimal(str(v or 0))


async def _fund_net(db, project_id) -> Decimal:
    rows = (await db.execute(
        select(FundRelease.amount, FundRelease.direction)
        .where(FundRelease.project_id == project_id)
        .where(FundRelease.deleted_at.is_(None))
    )).all()
    rel = sum((r.amount for r in rows if r.direction == FundDirection.RELEASE), Decimal(0))
    ret = sum((r.amount for r in rows if r.direction == FundDirection.RETURN), Decimal(0))
    return rel - ret


async def main():
    print(f"{DIM}v4 follow-up — advance + float + budget separation verification{RESET}")
    print(f"{DIM}=============================================================={RESET}")

    async with AsyncSessionLocal() as db:
        accountant = await _ensure(db, Role.ACCOUNTANT)
        at = await _ensure(db, Role.ACCOUNTS_TEAM)
        for r in (Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.FINANCE_CONTROLLER,
                  Role.CEO, Role.PRODUCER):
            await _ensure(db, r)

        proj = Project(
            id=str(uuid.uuid4()), name="ADV-TEST",
            code=f"_ADV_{int(time.time() * 1000)}",
            budget_total=Decimal("10000000"), is_active=True,
        )
        db.add(proj); await db.flush()
        db.add(ProjectAssignment(user_id=accountant.id, project_id=proj.id))
        for r in (Role.EXECUTIVE_PRODUCER,):
            u = await _ensure(db, r)
            db.add(ProjectAssignment(user_id=u.id, project_id=proj.id))
        await db.flush()

        chain_roles = (Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
                       Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER)

        section("1) Initial state — both planes at zero")
        if (b := await _budget(db, proj.id)) != Decimal(0):
            fail(f"budget != 0, got {b}")
        if (c := await _float_drain(db, proj.id)) != Decimal(0):
            fail(f"float drain != 0, got {c}")
        if (n := await _fund_net(db, proj.id)) != Decimal(0):
            fail(f"net advance != 0, got {n}")
        ok("budget=0, float drain=0, net advance=0")

        section("2) ADVANCE PR raised → chain to PAID → cash released to Accountant")
        pr_adv = PaymentRequisition(
            project_id=proj.id, pr_no=1, pr_type=PRType.ADVANCE,
            prepared_by_id=accountant.id, advance_holder_id=accountant.id,
            status=PRStatus.IN_APPROVAL, raised_at=datetime.utcnow(),
            advance_amount=Decimal("100000"), title="Daily shoot advance",
        )
        db.add(pr_adv); await db.flush()
        await pr_chain.create_chain(db, pr_adv, accountant)
        await db.flush()
        for role_val in chain_roles:
            actor = await _ensure(db, role_val)
            step = await pr_chain.current_step(db, pr_adv)
            await pr_chain.advance_or_complete(db, pr_adv, step, actor, None)
            await db.flush()
        pr_adv.status = PRStatus.PAID
        pr_adv.paid_at = datetime.utcnow()
        pr_adv.paid_by_id = at.id
        await db.flush()
        # Record the cash release backing the paid advance.
        db.add(FundRelease(
            project_id=proj.id, cashier_id=accountant.id, released_by_id=at.id,
            amount=Decimal("100000"), direction=FundDirection.RELEASE,
            mode=PaymentMode.CASH, release_date=date.today(),
        ))
        await db.flush()
        b = await _budget(db, proj.id)
        n = await _fund_net(db, proj.id)
        if b != Decimal(0):
            fail(f"ADVANCE PAID must not reduce budget; got {b}")
        if n != Decimal("100000"):
            fail(f"FundRelease should leave net advance = 1L, got {n}")
        ok(f"budget stays 0; net advance = {n} (cash is in the Accountant's pocket)")

        section("3) Accountant logs cash spends from float (₹40k + ₹30k)")
        for num, amt, head in [(1, Decimal("40000"), "Art"),
                                (2, Decimal("30000"), "Catering")]:
            db.add(Entry(
                project_id=proj.id, entry_number=num, entry_date=date.today(),
                vendor_name=f"Cash V #{num}", category=head,
                description=f"Cash spend #{num}", department=head,
                head_of_expense=head, sub_head_of_expense="General",
                total_bill_amount=amt, amount_to_be_paid=amt,
                gst_amount=Decimal(0), tds_amount=Decimal(0),
                payment_mode=PaymentMode.CASH, status=EntryStatus.PENDING,
                created_by_id=accountant.id,
            ))
        await db.flush()
        if (b := await _budget(db, proj.id)) != Decimal(0):
            fail(f"cash-ledger spends must NOT reduce budget; got {b}")
        if (c := await _float_drain(db, proj.id)) != Decimal("70000"):
            fail(f"float drain should be 70k, got {c}")
        cih = (await _fund_net(db, proj.id)) - c
        if cih != Decimal("30000"):
            fail(f"cash in hand should be 30k, got {cih}")
        ok(f"budget stays 0; float drained {c}; cash_in_hand = {cih}")

        section("4) VENDOR PR — chain to PAID — budget reduces; float UNCHANGED")
        e_vendor = Entry(
            project_id=proj.id, entry_number=3, entry_date=date.today(),
            vendor_name="HO-paid Vendor", category="Costume",
            description="Vendor invoice", head_of_expense="Costume",
            sub_head_of_expense="Hero",
            total_bill_amount=Decimal("20000"), amount_to_be_paid=Decimal("20000"),
            gst_amount=Decimal(0), tds_amount=Decimal(0),
            payment_mode=PaymentMode.CASH, status=EntryStatus.PENDING,
            created_by_id=accountant.id,
        )
        db.add(e_vendor); await db.flush()
        pr_vendor = PaymentRequisition(
            project_id=proj.id, pr_no=2, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Vendor PR",
        )
        db.add(pr_vendor); await db.flush()
        e_vendor.payment_req_id = pr_vendor.id
        await pr_chain.create_chain(db, pr_vendor, accountant)
        await db.flush()
        for role_val in chain_roles:
            actor = await _ensure(db, role_val)
            step = await pr_chain.current_step(db, pr_vendor)
            await pr_chain.advance_or_complete(db, pr_vendor, step, actor, None)
            await db.flush()
        pr_vendor.status = PRStatus.PAID
        pr_vendor.paid_at = datetime.utcnow()
        pr_vendor.paid_by_id = at.id
        await db.flush()
        b = await _budget(db, proj.id)
        c = await _float_drain(db, proj.id)
        if b != Decimal("20000"):
            fail(f"PAID VENDOR PR must reduce budget by 20k; got {b}")
        if c != Decimal("70000"):
            fail(f"float drain MUST stay at 70k after PR PAID; got {c}")
        ok(f"budget = {b} (vendor PR counted); float drain still {c} (PR line items don't drain float)")

        await db.rollback()
        print(f"\n  {DIM}(test data rolled back — no persistent changes){RESET}")

    print(f"\n{GREEN}ALL ASSERTIONS PASSED — advance/float/budget planes correctly separated.{RESET}\n")


if __name__ == "__main__":
    asyncio.run(main())
