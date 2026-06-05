"""Pytest version of the Cash Ledger invariant verification.

Run:
    pip install pytest pytest-asyncio
    cd backend
    pytest tests/test_cash_ledger_invariant.py -v

Asserts that fund releases (Plane B) NEVER contribute to total_spent / burn
(Plane A) — the core promise of the Cash Ledger feature. The same scenarios
are also runnable as a standalone script for visual confirmation:

    python scripts/verify_cash_ledger_invariant.py

Walks the brief's §5 scenarios on a throwaway test project, rolled back at
the end so no rows persist. Requires an active cashier + accountant in the
dev DB (seed.py).
"""
from __future__ import annotations
from datetime import date
from decimal import Decimal

import pytest
import pytest_asyncio
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import AsyncSessionLocal
from app.models.user import User, Role
from app.models.project import Project
from app.models.entry import Entry, EntryStatus, PaymentMode
from app.models.fund_release import FundRelease, FundDirection
from app.services.entry_math import entry_spend_amount_expr
from app.services.cash_math import cash_spent_amount_expr


@pytest_asyncio.fixture()
async def db() -> AsyncSession:
    """Each test runs inside a session that we ROLL BACK at the end —
    no persistent state. Tests must use this fixture, never AsyncSessionLocal
    directly."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.rollback()


async def _seed_actors(db: AsyncSession) -> tuple[User, User]:
    """Find one active cashier + one active accountant from the seeded DB.
    Aborts the test (xfail) if seed.py hasn't been run."""
    cashier = (await db.execute(
        select(User).where(User.role == Role.ACCOUNTANT).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()
    accountant = (await db.execute(
        select(User).where(User.role == Role.ACCOUNTS_TEAM).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()
    if not cashier or not accountant:
        pytest.skip("seed.py hasn't run — no cashier/accountant users in DB")
    return cashier, accountant


async def _make_test_project(db: AsyncSession) -> Project:
    """Throwaway project with a 10L budget. Rolled back at end of test."""
    import time
    proj = Project(
        name="CASH-LEDGER-INVARIANT-TEST",
        code=f"_CLT_{int(time.time() * 1000)}",
        budget_total=Decimal("1000000"),
        is_active=True,
    )
    db.add(proj)
    await db.flush()
    return proj


async def _budget_spent(db: AsyncSession, project_id: str) -> Decimal:
    """Plane A — Σ net_payable over all non-deleted entries, ALL modes."""
    return (await db.execute(
        select(func.coalesce(func.sum(entry_spend_amount_expr()), 0))
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
    )).scalar() or Decimal(0)


async def _cash_spent(db: AsyncSession, project_id: str) -> Decimal:
    """Plane B — CASH-mode entries only. v2: this is the figure that drains
    the cashier's float. Bank/UPI/cheque entries don't count here."""
    return (await db.execute(
        select(func.coalesce(func.sum(cash_spent_amount_expr()), 0))
        .where(Entry.project_id == project_id)
        .where(Entry.deleted_at.is_(None))
    )).scalar() or Decimal(0)


async def _net_advance(db: AsyncSession, project_id: str) -> Decimal:
    """Plane B — gross_released − total_returned. The cashier's net float
    received from HO; distinct from gross so a return is never hidden."""
    rows = (await db.execute(
        select(FundRelease.amount, FundRelease.direction)
        .where(FundRelease.project_id == project_id)
        .where(FundRelease.deleted_at.is_(None))
    )).all()
    return sum(
        (r.amount if r.direction == FundDirection.RELEASE else -r.amount for r in rows),
        Decimal(0),
    )


def _make_entry(
    project_id: str, num: int, amount: Decimal, mode: PaymentMode,
    cashier_id: str, dept: str = "Art",
) -> Entry:
    return Entry(
        project_id=project_id, entry_number=num, entry_date=date.today(),
        vendor_name=f"Vendor #{num}", category="Production Design",
        description=f"Entry #{num} ({mode.value})", department=dept,
        head_of_expense="Production Design",
        total_bill_amount=amount, amount_to_be_paid=amount,
        gst_amount=Decimal(0), tds_amount=Decimal(0),
        payment_mode=mode, status=EntryStatus.PENDING,
        created_by_id=cashier_id,
    )


@pytest.mark.asyncio
async def test_release_does_not_touch_budget(db: AsyncSession):
    """v2 scenario 1: a release of ₹1,00,000 must NOT increase budget_spent."""
    cashier, accountant = await _seed_actors(db)
    proj = await _make_test_project(db)

    db.add(FundRelease(
        project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
        amount=Decimal("100000"), direction=FundDirection.RELEASE,
        mode=PaymentMode.CASH, release_date=date.today(),
    ))
    await db.flush()

    assert await _budget_spent(db, proj.id) == Decimal("0")
    assert await _cash_spent(db, proj.id) == Decimal("0")
    assert await _net_advance(db, proj.id) == Decimal("100000")


@pytest.mark.asyncio
async def test_cash_entry_drains_only_float_not_budget_twice(db: AsyncSession):
    """v2 scenario 2: a ₹40k CASH entry moves both budget_spent AND cash_spent
    by 40k, leaving cash_in_hand at ₹60k."""
    cashier, accountant = await _seed_actors(db)
    proj = await _make_test_project(db)

    db.add(FundRelease(
        project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
        amount=Decimal("100000"), direction=FundDirection.RELEASE,
        mode=PaymentMode.CASH, release_date=date.today(),
    ))
    db.add(_make_entry(proj.id, 1, Decimal("40000"), PaymentMode.CASH, cashier.id))
    await db.flush()

    assert await _budget_spent(db, proj.id) == Decimal("40000")
    assert await _cash_spent(db, proj.id) == Decimal("40000")
    net = await _net_advance(db, proj.id)
    assert net - await _cash_spent(db, proj.id) == Decimal("60000")  # cash_in_hand


@pytest.mark.asyncio
async def test_bank_transfer_does_not_drain_float(db: AsyncSession):
    """v2 scenario 3 — the LOAD-BEARING test. After:
        - release ₹1L cash
        - log ₹40k CASH props
        - log ₹50k BANK_TRANSFER camera
    expect:
        budget_spent = ₹90k (both modes counted)
        cash_spent   = ₹40k (CASH only)
        cash_in_hand = ₹60k  ← NOT ₹10k. This is what the v2 patch fixes.
    """
    cashier, accountant = await _seed_actors(db)
    proj = await _make_test_project(db)

    db.add(FundRelease(
        project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
        amount=Decimal("100000"), direction=FundDirection.RELEASE,
        mode=PaymentMode.CASH, release_date=date.today(),
    ))
    db.add(_make_entry(proj.id, 1, Decimal("40000"), PaymentMode.CASH, cashier.id, "Art"))
    db.add(_make_entry(proj.id, 2, Decimal("50000"), PaymentMode.BANK_TRANSFER, cashier.id, "Camera"))
    await db.flush()

    budget = await _budget_spent(db, proj.id)
    cash   = await _cash_spent(db, proj.id)
    net    = await _net_advance(db, proj.id)

    assert budget == Decimal("90000"), f"budget_spent={budget}, expected 90000"
    assert cash   == Decimal("40000"), f"cash_spent={cash}, expected 40000 (CASH only)"
    assert net - cash == Decimal("60000"), \
        "BANK_TRANSFER drained float — v2 cash-only fix REGRESSED"


@pytest.mark.asyncio
async def test_no_double_count(db: AsyncSession):
    """v2 scenario 4: budget_spent must equal 90,000 — never 1,90,000 (release
    counted) or 1,00,000 (release-as-spend). The core budget invariant."""
    cashier, accountant = await _seed_actors(db)
    proj = await _make_test_project(db)

    db.add(FundRelease(
        project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
        amount=Decimal("100000"), direction=FundDirection.RELEASE,
        mode=PaymentMode.CASH, release_date=date.today(),
    ))
    db.add(_make_entry(proj.id, 1, Decimal("40000"), PaymentMode.CASH, cashier.id))
    db.add(_make_entry(proj.id, 2, Decimal("50000"), PaymentMode.BANK_TRANSFER, cashier.id))
    await db.flush()

    spent = await _budget_spent(db, proj.id)
    assert spent != Decimal("190000"), "release double-counted into budget"
    assert spent != Decimal("100000"), "release treated as spend"
    assert spent == Decimal("90000")


@pytest.mark.asyncio
async def test_return_reduces_net_advance_not_budget(db: AsyncSession):
    """v2 scenario 5: returning ₹20k unspent float reduces net_advance, but
    never touches budget_spent or cash_spent."""
    cashier, accountant = await _seed_actors(db)
    proj = await _make_test_project(db)

    db.add(FundRelease(
        project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
        amount=Decimal("100000"), direction=FundDirection.RELEASE,
        mode=PaymentMode.CASH, release_date=date.today(),
    ))
    db.add(_make_entry(proj.id, 1, Decimal("40000"), PaymentMode.CASH, cashier.id))
    await db.flush()
    budget_before = await _budget_spent(db, proj.id)
    cash_before = await _cash_spent(db, proj.id)

    db.add(FundRelease(
        project_id=proj.id, cashier_id=cashier.id, released_by_id=accountant.id,
        amount=Decimal("20000"), direction=FundDirection.RETURN,
        mode=PaymentMode.CASH, release_date=date.today(),
    ))
    await db.flush()

    assert await _budget_spent(db, proj.id) == budget_before  # untouched
    assert await _cash_spent(db, proj.id)   == cash_before    # untouched
    assert await _net_advance(db, proj.id)  == Decimal("80000")
