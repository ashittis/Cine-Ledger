"""Cash Ledger + Budget invariant verification — v4 follow-up edition.

Runs against the dev DB:

    cd backend
    python scripts/verify_cash_ledger_invariant.py

The model after the PR/float separation:
  • Movie budget reduces ONLY when a PR is marked PAID (PR line items count
    via entry_math.entry_spend_amount_expr against PAID parents).
  • Accountant's cash float reduces ONLY when a non-PR CASH-mode entry is
    logged (Cash Ledger spends — cash_math.cash_spent_amount_expr).
  • PR line items (regardless of payment_mode) NEVER drain the Accountant's
    float — HO pays the vendor directly.

Scenarios (each rolled back at the end):
  1. Standalone Cash Ledger spend (non-PR CASH) → drains float, NOT budget
  2. Standalone BANK_TRANSFER entry → no float change, no budget change
  3. PR-IN_APPROVAL with CASH line item → no float change, no budget change
  4. Same PR marked PAID → budget reduces; float UNCHANGED
  5. Top-up release + cashier return → float math
  6. Budget breakdown queries — float spends appear in their own column

Exits 0 on success, non-zero on first failed assertion.
"""
import asyncio
import sys
from datetime import date, datetime
from decimal import Decimal

try:
    sys.stdout.reconfigure(encoding="utf-8")
except (AttributeError, OSError):
    pass
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

import sys as _sys, os as _os
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))

from app.database import AsyncSessionLocal  # noqa: E402
from app.models.user import User, Role  # noqa: E402
from app.models.project import Project  # noqa: E402
from app.models.entry import Entry, EntryStatus, PaymentMode  # noqa: E402
from app.models.fund_release import FundRelease, FundDirection  # noqa: E402
from app.models.payment_requisition import PaymentRequisition, PRStatus, PRType  # noqa: E402
from app.services.entry_math import entry_spend_amount_expr  # noqa: E402
from app.services.cash_math import cash_spent_amount_expr  # noqa: E402
from app.services import pr_chain  # noqa: E402
from app.routers.budget import _paid_map, _float_spend_map  # noqa: E402


GREEN = "\033[92m"; RED = "\033[91m"; DIM = "\033[2m"; RESET = "\033[0m"


def ok(msg: str) -> None: print(f"  {GREEN}✓{RESET} {msg}")
def fail(msg: str) -> None:
    print(f"  {RED}✗ {msg}{RESET}"); sys.exit(1)
def section(msg: str) -> None: print(f"\n{msg}")


async def _ensure(db: AsyncSession, role: Role) -> User:
    u = (await db.execute(
        select(User).where(User.role == role).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()
    if u: return u
    import uuid
    new = User(
        id=str(uuid.uuid4()), name=f"Test-{role.value}",
        email=f"test-{role.value}-{int(datetime.utcnow().timestamp() * 1000)}@local",
        password_hash="x", role=role, is_active=True,
    )
    db.add(new); await db.flush()
    return new


async def _aggregates(db: AsyncSession, project_id: str) -> dict:
    budget_spent = (await db.execute(
        select(func.coalesce(func.sum(entry_spend_amount_expr()), 0))
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
    )).scalar() or Decimal(0)

    released_rows = (await db.execute(
        select(FundRelease.amount, FundRelease.direction)
        .where(FundRelease.project_id == project_id)
        .where(FundRelease.deleted_at.is_(None))
    )).all()
    gross = sum((r.amount for r in released_rows if r.direction == FundDirection.RELEASE), Decimal(0))
    returned = sum((r.amount for r in released_rows if r.direction == FundDirection.RETURN), Decimal(0))
    net_advance = gross - returned

    cash_spent = (await db.execute(
        select(func.coalesce(func.sum(cash_spent_amount_expr()), 0))
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
    )).scalar() or Decimal(0)
    return {
        "budget_spent": Decimal(budget_spent),
        "net_advance": net_advance,
        "cash_spent": Decimal(cash_spent),
        "cash_in_hand": net_advance - Decimal(cash_spent),
    }


async def _assert(db: AsyncSession, project_id: str, *,
                  budget: Decimal, net_advance: Decimal, cash: Decimal) -> None:
    a = await _aggregates(db, project_id)
    if a["budget_spent"] != budget:
        fail(f"budget_spent == {a['budget_spent']} (expected {budget})")
    if a["net_advance"] != net_advance:
        fail(f"net_advance == {a['net_advance']} (expected {net_advance})")
    if a["cash_spent"] != cash:
        fail(f"cash_spent == {a['cash_spent']} (expected {cash})")
    ok(f"budget={a['budget_spent']}  net_adv={a['net_advance']}  "
       f"cash_spent={a['cash_spent']}  cash_in_hand={a['cash_in_hand']}")


async def main() -> None:
    print(f"{DIM}Cash Ledger + Budget invariant verification (v4 follow-up){RESET}")
    print(f"{DIM}========================================================={RESET}")
    async with AsyncSessionLocal() as db:
        cashier = await _ensure(db, Role.ACCOUNTANT)
        accountant = await _ensure(db, Role.ACCOUNTS_TEAM)
        for r in (Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.FINANCE_CONTROLLER,
                  Role.CEO, Role.PRODUCER):
            await _ensure(db, r)
        print(f"  cashier (Accountant) = {cashier.name!r}; HO Account's Team = {accountant.name!r}")

        proj = Project(
            name="CASH-LEDGER-INVARIANT-TEST",
            code=f"_CLT_{int(asyncio.get_event_loop().time() * 1000)}",
            budget_total=Decimal("1000000"), is_active=True,
        )
        db.add(proj); await db.flush()
        print(f"  test project id={proj.id}")

        # Optional budget line so the float-spend column can attribute correctly.
        from app.models.budget_line import BudgetLine
        bl = BudgetLine(
            project_id=proj.id, head_of_expense="Art",
            sub_head_of_expense="Set", particular_name="Test particular",
            budgeted_amount=Decimal("100000"),
            created_by_id=accountant.id,
        )
        db.add(bl); await db.flush()

        def cash_spend(num: int, amount: Decimal, head: str = "Art", sub: str = "Set",
                       budget_line_id: str | None = None) -> Entry:
            """Cash Ledger spend — non-PR, CASH mode. Drains float only."""
            return Entry(
                project_id=proj.id, entry_number=num, entry_date=date.today(),
                vendor_name=f"Cash V #{num}", category=head,
                description=f"Cash spend #{num}",
                head_of_expense=head, sub_head_of_expense=sub,
                budget_line_id=budget_line_id,
                total_bill_amount=amount, amount_to_be_paid=amount,
                gst_amount=Decimal(0), tds_amount=Decimal(0),
                payment_mode=PaymentMode.CASH, status=EntryStatus.PENDING,
                created_by_id=cashier.id,
            )

        section("0) Release ₹1,00,000 cash to the Accountant (HO → cashier)")
        db.add(FundRelease(
            project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
            amount=Decimal("100000"), direction=FundDirection.RELEASE,
            mode=PaymentMode.CASH, release_date=date.today(),
        ))
        await db.flush()
        await _assert(db, proj.id, budget=Decimal(0), net_advance=Decimal("100000"), cash=Decimal(0))
        ok("release lands on Plane B only — budget unchanged")

        section("1) Cashier logs ₹40,000 CASH-LEDGER SPEND (non-PR)")
        db.add(cash_spend(1, Decimal("40000"), budget_line_id=bl.id))
        await db.flush()
        # Float drops; budget UNCHANGED because non-PR entries don't reduce it.
        await _assert(db, proj.id, budget=Decimal(0), net_advance=Decimal("100000"), cash=Decimal("40000"))
        ok("Cash Ledger spend drains float, budget stays at 0")

        section("2) Cashier logs ₹50,000 BANK_TRANSFER, non-PR")
        e_bt = Entry(
            project_id=proj.id, entry_number=2, entry_date=date.today(),
            vendor_name="Camera house", category="Camera",
            description="BT spend",
            head_of_expense="Camera", sub_head_of_expense="Rental",
            total_bill_amount=Decimal("50000"), amount_to_be_paid=Decimal("50000"),
            gst_amount=Decimal(0), tds_amount=Decimal(0),
            payment_mode=PaymentMode.BANK_TRANSFER, status=EntryStatus.PENDING,
            created_by_id=cashier.id,
        )
        db.add(e_bt); await db.flush()
        # Both planes still 0 (not PR), cash UNCHANGED (non-cash anyway).
        await _assert(db, proj.id, budget=Decimal(0), net_advance=Decimal("100000"), cash=Decimal("40000"))
        ok("Non-PR BANK_TRANSFER does NOT reduce budget (no PR → not counted)")

        section("3) PR with a CASH line item — raise → walk chain → mark PAID")
        e_pr = Entry(
            project_id=proj.id, entry_number=3, entry_date=date.today(),
            vendor_name="Vendor PR-1", category="Costume",
            description="Vendor invoice — paid by HO",
            head_of_expense="Costume", sub_head_of_expense="Hero",
            total_bill_amount=Decimal("30000"), amount_to_be_paid=Decimal("30000"),
            gst_amount=Decimal(0), tds_amount=Decimal(0),
            payment_mode=PaymentMode.CASH, status=EntryStatus.PENDING,
            created_by_id=cashier.id,
        )
        db.add(e_pr); await db.flush()
        pr = PaymentRequisition(
            project_id=proj.id, pr_no=1, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=cashier.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Float-test PR",
        )
        db.add(pr); await db.flush()
        e_pr.payment_req_id = pr.id
        await pr_chain.create_chain(db, pr, cashier)
        await db.flush()
        # CASH-mode line item, in-flight PR (not yet PAID) → budget still 0,
        # float UNCHANGED because PR line items don't drain float.
        await _assert(db, proj.id, budget=Decimal(0), net_advance=Decimal("100000"), cash=Decimal("40000"))
        ok("CASH-mode PR line item in IN_APPROVAL → budget=0, float untouched")

        # Walk the chain to APPROVED → PAID.
        for role_val in (Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
                         Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER):
            actor = await _ensure(db, role_val)
            step = await pr_chain.current_step(db, pr)
            await pr_chain.advance_or_complete(db, pr, step, actor, None)
            await db.flush()
        pr.status = PRStatus.PAID
        pr.paid_at = datetime.utcnow()
        pr.paid_by_id = accountant.id
        await db.flush()

        section("4) ★ After mark-paid: budget reduces; float STILL UNCHANGED")
        await _assert(db, proj.id, budget=Decimal("30000"), net_advance=Decimal("100000"), cash=Decimal("40000"))
        ok("PAID PR added ₹30,000 to budget; PR line item did NOT touch float")

        section("5) Return ₹20,000 unspent from cashier")
        db.add(FundRelease(
            project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
            amount=Decimal("20000"), direction=FundDirection.RETURN,
            mode=PaymentMode.CASH, release_date=date.today(),
        ))
        await db.flush()
        await _assert(db, proj.id, budget=Decimal("30000"), net_advance=Decimal("80000"), cash=Decimal("40000"))
        ok("return reduces net_advance; budget unaffected")

        section("6) Budget breakdown: float spend appears in its own column")
        paid = await _paid_map(db, proj.id)
        floats = await _float_spend_map(db, proj.id)
        if paid.get(bl.id, Decimal(0)) != Decimal(0):
            fail(f"budget line should have 0 in 'paid' (cash spend is non-PR), got {paid.get(bl.id)}")
        if floats.get(bl.id, Decimal(0)) != Decimal("40000"):
            fail(f"budget line should have ₹40k in 'float spends', got {floats.get(bl.id)}")
        ok("paid_amount = 0; float_spend_amount = 40000 — clean split")

        await db.rollback()
        print(f"\n  {DIM}(test project rolled back — no persistent changes){RESET}")

    print(f"\n{GREEN}ALL ASSERTIONS PASSED — PR / float planes correctly separated.{RESET}\n")


if __name__ == "__main__":
    asyncio.run(main())
