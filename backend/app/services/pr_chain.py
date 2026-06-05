"""The 7-step PR approval chain — single source of truth.

Per D4 of the v4 plan, the chain is hardcoded; per-project templates are a
future enhancement. The order matches the signature footer of the
production house's PR sheet:

  step 0  Accountant         (preparer; auto-approves on raise — implicit)
  step 1  Audit              company-wide
  step 2  Executive Producer per-project
  step 3  Account's Team     per-project
  step 4  Finance Controller company-wide
  step 5  CEO                company-wide
  step 6  Producer           company-wide (Chairman slot on the sheet)

A PR enters IN_APPROVAL with step 0 (Accountant) marked APPROVED implicitly —
the preparer's act of raising counts as their step's approval. The first
PENDING step is step 1 (Audit).

Locking discipline: every state-mutating helper here expects the caller to
have already locked the PR row with SELECT ... FOR UPDATE (see
lock_pr_for_action). The helpers themselves don't issue locks — they're
synchronous transition primitives that operate on a freshly-locked row.
"""
from datetime import datetime
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import Role, User
from app.models.payment_requisition import PaymentRequisition, PRStatus
from app.models.pr_approval_step import PRApprovalStep, PRStepStatus


# The seven roles, in chain order. Stable across every PR (D4).
PR_CHAIN: list[Role] = [
    Role.ACCOUNTANT,
    Role.AUDIT,
    Role.EXECUTIVE_PRODUCER,
    Role.ACCOUNTS_TEAM,
    Role.FINANCE_CONTROLLER,
    Role.CEO,
    Role.PRODUCER,
]


def chain_length() -> int:
    return len(PR_CHAIN)


async def create_chain(
    db: AsyncSession,
    pr: PaymentRequisition,
    preparer: User,
    approver_roles: list[Role] | None = None,
) -> None:
    """Mint the PRApprovalStep rows for a freshly-raised PR.

    Step 0 is the preparer's own role, auto-marked APPROVED with the preparer
    as approver. Steps 1..N are PENDING approvers in the supplied order.

    `approver_roles` lets the preparer pick the chain at raise time. When
    None (legacy /stamp + back-compat callers), defaults to the full
    canonical chain (PR_CHAIN minus the preparer's step).

    The caller is responsible for setting pr.status = IN_APPROVAL and
    pr.raised_at, and for validating `approver_roles` before this call
    (see `_validate_chain` in payment_requisitions.py).
    """
    if approver_roles is None:
        approver_roles = [r for r in PR_CHAIN if r != preparer.role]
    chain = [preparer.role, *approver_roles]
    now = datetime.utcnow()
    for idx, role in enumerate(chain):
        is_preparer_step = idx == 0
        db.add(PRApprovalStep(
            pr_id=pr.id,
            step_order=idx,
            role=role,
            status=PRStepStatus.APPROVED if is_preparer_step else PRStepStatus.PENDING,
            approver_id=preparer.id if is_preparer_step else None,
            decided_at=now if is_preparer_step else None,
            note="Raised by preparer" if is_preparer_step else None,
        ))


async def current_step(db: AsyncSession, pr: PaymentRequisition) -> PRApprovalStep | None:
    """The lowest-ordered PENDING step on this PR, or None if all done /
    not yet raised / returned."""
    result = await db.execute(
        select(PRApprovalStep)
        .where(PRApprovalStep.pr_id == pr.id)
        .where(PRApprovalStep.status == PRStepStatus.PENDING)
        .order_by(PRApprovalStep.step_order.asc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def awaiting_role(db: AsyncSession, pr: PaymentRequisition) -> Role | None:
    """Convenience: the role of the current PENDING step, or None."""
    step = await current_step(db, pr)
    return step.role if step else None


async def lock_pr_for_action(db: AsyncSession, pr_id: str) -> PaymentRequisition | None:
    """Acquire a row-level lock on the PR for a state-changing handler.

    Mirrors the pattern in app.services.entry_service._lock_and_require_status.
    Two concurrent approves on the same PR will serialize behind this lock,
    preserving the current-step invariant.
    """
    result = await db.execute(
        select(PaymentRequisition)
        .where(PaymentRequisition.id == pr_id)
        .where(PaymentRequisition.deleted_at.is_(None))
        .with_for_update()
    )
    return result.scalar_one_or_none()


async def advance_or_complete(
    db: AsyncSession, pr: PaymentRequisition, step: PRApprovalStep,
    actor: User, note: str | None,
) -> bool:
    """Mark the given step APPROVED by `actor`. If it was the last step on
    THIS PR's chain (not the hardcoded canonical chain — chains are now
    configurable per-PR), transition the PR to APPROVED. Returns True if
    this was the last step.
    """
    now = datetime.utcnow()
    step.status = PRStepStatus.APPROVED
    step.approver_id = actor.id
    step.decided_at = now
    if note:
        step.note = note

    # Find the actual chain length for THIS PR. Variable-length chains (v4
    # follow-up) mean we can't rely on len(PR_CHAIN).
    max_order = (await db.execute(
        select(func.max(PRApprovalStep.step_order))
        .where(PRApprovalStep.pr_id == pr.id)
    )).scalar()
    if max_order is not None and step.step_order == int(max_order):
        pr.status = PRStatus.APPROVED
        pr.approved_at = now
        return True
    return False


async def return_to_preparer(
    db: AsyncSession, pr: PaymentRequisition, step: PRApprovalStep,
    actor: User, reason: str,
) -> None:
    """Mark the given step RETURNED with a reason, flip the PR to RETURNED.

    The other steps stay as they are (some APPROVED, some PENDING) — they
    get reset on /raise via reset_steps_for_reraise().
    """
    step.status = PRStepStatus.RETURNED
    step.approver_id = actor.id
    step.decided_at = datetime.utcnow()
    step.note = reason
    pr.status = PRStatus.RETURNED


async def reset_steps_for_reraise(db: AsyncSession, pr: PaymentRequisition, preparer: User) -> None:
    """Wipe all step approvals and reset to PENDING for a re-raise.

    Step 0 (preparer's step) is auto-approved again. Audit log carries the
    history of previous approvals/returns — the step rows themselves are
    snapshot-only.
    """
    now = datetime.utcnow()
    result = await db.execute(
        select(PRApprovalStep)
        .where(PRApprovalStep.pr_id == pr.id)
        .order_by(PRApprovalStep.step_order.asc())
    )
    steps = result.scalars().all()
    for s in steps:
        if s.step_order == 0:
            s.status = PRStepStatus.APPROVED
            s.approver_id = preparer.id
            s.decided_at = now
            s.note = "Re-raised by preparer"
        else:
            s.status = PRStepStatus.PENDING
            s.approver_id = None
            s.decided_at = None
            s.note = None
