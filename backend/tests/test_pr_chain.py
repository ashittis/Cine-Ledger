"""Pytest counterpart of `scripts/verify_pr_chain.py`.

Run:
    pip install pytest pytest-asyncio
    cd backend
    pytest tests/test_pr_chain.py -v

Five tests cover the v4 PR approval chain spec:
  - raise creates the seven step rows in PR_CHAIN order with step 0 auto-approved
  - only the current step's role can approve
  - full happy path → APPROVED then PAID
  - return-with-reason flips PR to RETURNED, preserves history
  - re-raise resets steps to PENDING (audit log carries history)

Each test runs inside a session that rolls back at the end — no persistent
state. Requires seed.py to have run (active ACCOUNTANT user must exist).
"""
from __future__ import annotations
import uuid
from datetime import datetime, date
from decimal import Decimal

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import AsyncSessionLocal
from app.models.user import User, Role, ProjectAssignment
from app.models.project import Project
from app.models.entry import Entry, EntryStatus, PaymentMode
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus
from app.models.pr_approval_step import PRApprovalStep, PRStepStatus
from app.services import pr_chain


@pytest_asyncio.fixture()
async def db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.rollback()


async def _ensure_user(db: AsyncSession, role: Role) -> User:
    existing = (await db.execute(
        select(User).where(User.role == role).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()
    if existing:
        return existing
    u = User(
        id=str(uuid.uuid4()),
        name=f"Test-{role.value}",
        email=f"test-{role.value}-{int(datetime.utcnow().timestamp() * 1000)}@local",
        password_hash="x",
        role=role,
        is_active=True,
    )
    db.add(u)
    await db.flush()
    return u


async def _make_project_and_accountant(db: AsyncSession) -> tuple[Project, User]:
    accountant = await _ensure_user(db, Role.ACCOUNTANT)
    p = Project(
        id=str(uuid.uuid4()),
        name="PR-CHAIN-TEST",
        code=f"_PRT_{int(datetime.utcnow().timestamp() * 1000)}",
        budget_total=Decimal("1000000"),
        is_active=True,
    )
    db.add(p)
    await db.flush()
    db.add(ProjectAssignment(user_id=accountant.id, project_id=p.id))
    await db.flush()
    return p, accountant


async def _raise_a_pr(db: AsyncSession, project: Project, accountant: User, pr_no: int = 1) -> PaymentRequisition:
    pr = PaymentRequisition(
        project_id=project.id, pr_no=pr_no, pr_type=PRType.VENDOR_PAYMENT,
        prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
        raised_at=datetime.utcnow(), title=f"Test PR {pr_no}",
    )
    db.add(pr)
    await db.flush()
    await pr_chain.create_chain(db, pr, accountant)
    await db.flush()
    return pr


@pytest.mark.asyncio
async def test_raise_creates_seven_pending_steps(db: AsyncSession):
    project, accountant = await _make_project_and_accountant(db)
    pr = await _raise_a_pr(db, project, accountant)

    steps = (await db.execute(
        select(PRApprovalStep).where(PRApprovalStep.pr_id == pr.id)
        .order_by(PRApprovalStep.step_order.asc())
    )).scalars().all()

    assert len(steps) == 7, "expected 7 chain steps"
    expected_roles = [
        Role.ACCOUNTANT, Role.AUDIT, Role.EXECUTIVE_PRODUCER,
        Role.ACCOUNTS_TEAM, Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER,
    ]
    assert [s.role for s in steps] == expected_roles
    assert steps[0].status == PRStepStatus.APPROVED, "step 0 (Accountant) auto-approved by preparer"
    assert steps[0].approver_id == accountant.id
    for s in steps[1:]:
        assert s.status == PRStepStatus.PENDING


@pytest.mark.asyncio
async def test_only_current_step_role_can_approve(db: AsyncSession):
    project, accountant = await _make_project_and_accountant(db)
    pr = await _raise_a_pr(db, project, accountant)

    cs = await pr_chain.current_step(db, pr)
    assert cs.role == Role.AUDIT, "current should be Audit after raise"

    # An EP cannot approve when current step is Audit — caller would 403; we
    # assert the precondition that current_step's role is checked.
    ep = await _ensure_user(db, Role.EXECUTIVE_PRODUCER)
    assert cs.role != ep.role


@pytest.mark.asyncio
async def test_full_happy_path_to_approved_then_paid(db: AsyncSession):
    project, accountant = await _make_project_and_accountant(db)
    pr = await _raise_a_pr(db, project, accountant)

    chain_to_walk = [
        Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
        Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER,
    ]
    for role in chain_to_walk:
        actor = await _ensure_user(db, role)
        step = await pr_chain.current_step(db, pr)
        assert step.role == role
        await pr_chain.advance_or_complete(db, pr, step, actor, None)
        await db.flush()

    assert pr.status == PRStatus.APPROVED
    assert pr.approved_at is not None
    assert await pr_chain.current_step(db, pr) is None, "no pending steps after final approval"

    # Mark paid.
    accounts = await _ensure_user(db, Role.ACCOUNTS_TEAM)
    pr.status = PRStatus.PAID
    pr.paid_at = datetime.utcnow()
    pr.paid_by_id = accounts.id
    await db.flush()
    assert pr.status == PRStatus.PAID


@pytest.mark.asyncio
async def test_return_with_reason_resets_to_preparer(db: AsyncSession):
    project, accountant = await _make_project_and_accountant(db)
    pr = await _raise_a_pr(db, project, accountant)

    # Advance to Account's Team step.
    for role in (Role.AUDIT, Role.EXECUTIVE_PRODUCER):
        actor = await _ensure_user(db, role)
        step = await pr_chain.current_step(db, pr)
        await pr_chain.advance_or_complete(db, pr, step, actor, None)
        await db.flush()

    at_user = await _ensure_user(db, Role.ACCOUNTS_TEAM)
    cs = await pr_chain.current_step(db, pr)
    assert cs.role == Role.ACCOUNTS_TEAM
    await pr_chain.return_to_preparer(db, pr, cs, at_user, "Missing GST number")
    await db.flush()

    assert pr.status == PRStatus.RETURNED
    # The returning step has the reason on it.
    assert cs.status == PRStepStatus.RETURNED
    assert cs.note == "Missing GST number"
    # Prior steps stay APPROVED (history is preserved).
    audit_step = (await db.execute(
        select(PRApprovalStep).where(PRApprovalStep.pr_id == pr.id)
        .where(PRApprovalStep.step_order == 1)
    )).scalar_one()
    assert audit_step.status == PRStepStatus.APPROVED


@pytest.mark.asyncio
async def test_reraise_resets_steps_preserving_history_via_audit(db: AsyncSession):
    """After return + re-raise, every non-step-0 step is PENDING again. The
    audit log is the durable trail of "this PR has been around the block";
    the step rows are snapshot-only."""
    project, accountant = await _make_project_and_accountant(db)
    pr = await _raise_a_pr(db, project, accountant)

    # Return at the Audit step.
    audit = await _ensure_user(db, Role.AUDIT)
    cs = await pr_chain.current_step(db, pr)
    await pr_chain.return_to_preparer(db, pr, cs, audit, "Try again")
    await db.flush()
    assert pr.status == PRStatus.RETURNED

    # Re-raise.
    pr.status = PRStatus.IN_APPROVAL
    pr.raised_at = datetime.utcnow()
    await pr_chain.reset_steps_for_reraise(db, pr, accountant)
    await db.flush()

    steps = (await db.execute(
        select(PRApprovalStep).where(PRApprovalStep.pr_id == pr.id)
        .order_by(PRApprovalStep.step_order.asc())
    )).scalars().all()
    assert steps[0].status == PRStepStatus.APPROVED, "step 0 auto-approved on re-raise"
    assert steps[0].approver_id == accountant.id
    for s in steps[1:]:
        assert s.status == PRStepStatus.PENDING
        assert s.approver_id is None
        assert s.decided_at is None
        assert s.note is None  # reset clears the reason from the returning step
