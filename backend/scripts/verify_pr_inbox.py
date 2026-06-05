"""Verify the v4-follow-up inbox model: every active PR is visible to every
user with project access, and `requires_my_action` flags the rows that need
the viewer to do something.

Visibility rules:
  - DRAFT  → only the preparer sees it
  - IN_APPROVAL / APPROVED / RETURNED → every viewer with project access sees it
  - PAID   → invisible to everyone

`requires_my_action`:
  - preparer on DRAFT or RETURNED   → True
  - current-step role on IN_APPROVAL → True
  - Account's Team / Admin on APPROVED → True (the close-out acknowledgement)
  - otherwise                         → False

Throwaway test data rolled back at the end.
"""
import asyncio
import sys
from datetime import datetime
from decimal import Decimal
import uuid, time
from sqlalchemy import select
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
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus  # noqa: E402
from app.services import pr_chain  # noqa: E402
from app.routers.payment_requisitions import _fetch_inbox_prs, _requires_action  # noqa: E402
from app.dependencies.access import GLOBAL_ROLES  # noqa: E402


GREEN = "\033[92m"
RED = "\033[91m"
DIM = "\033[2m"
RESET = "\033[0m"


def ok(msg: str) -> None: print(f"  {GREEN}✓{RESET} {msg}")
def fail(msg: str) -> None:
    print(f"  {RED}✗ {msg}{RESET}"); sys.exit(1)
def section(msg: str) -> None: print(f"\n{msg}")


async def _ensure_user(db: AsyncSession, role: Role) -> User:
    existing = (await db.execute(
        select(User).where(User.role == role).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()
    if existing:
        return existing
    u = User(
        id=str(uuid.uuid4()), name=f"Test-{role.value}",
        email=f"test-{role.value}-{int(datetime.utcnow().timestamp() * 1000)}@local",
        password_hash="x", role=role, is_active=True,
    )
    db.add(u); await db.flush()
    return u


async def _assert_visible(db: AsyncSession, user: User, pr: PaymentRequisition, *, who: str) -> None:
    inbox = await _fetch_inbox_prs(db, user, None)
    if pr.id not in {p.id for p in inbox}:
        fail(f"{who} should see PR-{pr.pr_no} in inbox, but didn't")


async def _assert_invisible(db: AsyncSession, user: User, pr: PaymentRequisition, *, who: str) -> None:
    inbox = await _fetch_inbox_prs(db, user, None)
    if pr.id in {p.id for p in inbox}:
        fail(f"{who} should NOT see PR-{pr.pr_no} in inbox, but did")


async def _assert_action(db: AsyncSession, user: User, pr: PaymentRequisition, *, who: str) -> None:
    if not _requires_action(pr, user):
        fail(f"{who} should require action on PR-{pr.pr_no}, but didn't")


async def _assert_no_action(db: AsyncSession, user: User, pr: PaymentRequisition, *, who: str) -> None:
    if _requires_action(pr, user):
        fail(f"{who} should NOT require action on PR-{pr.pr_no}, but did")


async def main() -> None:
    print(f"{DIM}v4 follow-up — unified inbox verification{RESET}")
    print(f"{DIM}========================================={RESET}")

    async with AsyncSessionLocal() as db:
        # Confirm the D2 follow-up that drives Bug-1's fix.
        section("0) Account's Team is company-wide")
        if Role.ACCOUNTS_TEAM not in GLOBAL_ROLES:
            fail("Role.ACCOUNTS_TEAM must be in GLOBAL_ROLES")
        ok("Role.ACCOUNTS_TEAM in GLOBAL_ROLES")

        accountant = await _ensure_user(db, Role.ACCOUNTANT)
        audit = await _ensure_user(db, Role.AUDIT)
        ep = await _ensure_user(db, Role.EXECUTIVE_PRODUCER)
        accounts = await _ensure_user(db, Role.ACCOUNTS_TEAM)
        fc = await _ensure_user(db, Role.FINANCE_CONTROLLER)
        ceo = await _ensure_user(db, Role.CEO)
        producer = await _ensure_user(db, Role.PRODUCER)

        proj = Project(
            id=str(uuid.uuid4()), name="UNIFIED-INBOX-TEST",
            code=f"_UI_{int(time.time() * 1000)}",
            budget_total=Decimal("1000000"), is_active=True,
        )
        db.add(proj); await db.flush()
        # Per-project roles need an assignment. ACCOUNTS_TEAM intentionally
        # does NOT — they're company-wide post-v4 and the bug it fixed
        # was AT users failing to see PRs without an assignment.
        for u in (accountant, ep):
            db.add(ProjectAssignment(user_id=u.id, project_id=proj.id))
        await db.flush()

        # ── DRAFT ────────────────────────────────────────────────────────
        section("1) DRAFT — only the preparer sees it; only they need action")
        pr = PaymentRequisition(
            project_id=proj.id, pr_no=1, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.DRAFT,
            title="Unified inbox test",
        )
        db.add(pr); await db.flush()
        await _assert_visible(db, accountant, pr, who="accountant (preparer)")
        await _assert_action(db, accountant, pr, who="accountant (preparer)")
        for u, label in [(audit, "audit"), (ep, "ep"), (accounts, "accounts_team"),
                         (fc, "finance_controller"), (ceo, "ceo"), (producer, "producer")]:
            await _assert_invisible(db, u, pr, who=label)
        ok("DRAFT visible only to preparer; only preparer requires action")

        # ── IN_APPROVAL ──────────────────────────────────────────────────
        section("2) Raise → visible to everyone with project access; only current-step role needs action")
        pr.status = PRStatus.IN_APPROVAL
        pr.raised_at = datetime.utcnow()
        await pr_chain.create_chain(db, pr, accountant)
        await db.flush()
        # Step 1 (Audit) is the current PENDING step.
        for u, label in [(accountant, "accountant"), (audit, "audit"), (ep, "ep"),
                         (accounts, "accounts_team"), (fc, "finance_controller"),
                         (ceo, "ceo"), (producer, "producer")]:
            await _assert_visible(db, u, pr, who=label)
        await _assert_action(db, audit, pr, who="audit (current step)")
        for u, label in [(accountant, "accountant"), (ep, "ep"),
                         (accounts, "accounts_team"), (fc, "finance_controller"),
                         (ceo, "ceo"), (producer, "producer")]:
            await _assert_no_action(db, u, pr, who=label)
        ok("IN_APPROVAL visible to all; action-needed only for current step (audit)")

        # ── Walk the chain — visibility stays universal, action hops ────
        section("3) Walk the chain — visibility stays universal; action hops to next role")
        for actor, role_val, label in [
            (audit, Role.AUDIT, "audit"),
            (ep, Role.EXECUTIVE_PRODUCER, "ep"),
            (accounts, Role.ACCOUNTS_TEAM, "accounts_team"),
            (fc, Role.FINANCE_CONTROLLER, "finance_controller"),
            (ceo, Role.CEO, "ceo"),
        ]:
            step = await pr_chain.current_step(db, pr)
            if step is None or step.role != role_val:
                fail(f"expected current step {role_val.value}, got {step and step.role.value}")
            await _assert_action(db, actor, pr, who=label)
            await pr_chain.advance_or_complete(db, pr, step, actor, None)
            await db.flush()
            await _assert_visible(db, actor, pr, who=label)
            await _assert_no_action(db, actor, pr, who=label)
            ok(f"{label} approved → PR stays visible, action moves on")

        # ── Producer = final step ────────────────────────────────────────
        section("4) Producer is the final step → PR moves to APPROVED")
        step = await pr_chain.current_step(db, pr)
        if step is None or step.role != Role.PRODUCER:
            fail(f"expected PRODUCER, got {step and step.role.value}")
        await pr_chain.advance_or_complete(db, pr, step, producer, None)
        await db.flush()
        if pr.status != PRStatus.APPROVED:
            fail(f"expected APPROVED, got {pr.status.value}")
        ok("producer approved → PR APPROVED")

        # ── APPROVED — action sits with Account's Team for acknowledgement ─
        section("5) APPROVED — every viewer still sees the PR; only Account's Team has action")
        for u, label in [(accountant, "accountant"), (audit, "audit"), (ep, "ep"),
                         (accounts, "accounts_team"), (fc, "finance_controller"),
                         (ceo, "ceo"), (producer, "producer")]:
            await _assert_visible(db, u, pr, who=label)
        await _assert_action(db, accounts, pr, who="accounts_team (acknowledgement)")
        for u, label in [(accountant, "accountant"), (audit, "audit"), (ep, "ep"),
                         (fc, "finance_controller"), (ceo, "ceo"), (producer, "producer")]:
            await _assert_no_action(db, u, pr, who=label)
        ok("APPROVED → all see; action sits with Account's Team only")

        # ── PAID — invisible to everyone ─────────────────────────────────
        section("6) Mark PAID → PR disappears from every inbox")
        pr.status = PRStatus.PAID
        pr.paid_at = datetime.utcnow()
        pr.paid_by_id = accounts.id
        await db.flush()
        for u, label in [(accountant, "accountant"), (audit, "audit"), (ep, "ep"),
                         (accounts, "accounts_team"), (fc, "finance_controller"),
                         (ceo, "ceo"), (producer, "producer")]:
            await _assert_invisible(db, u, pr, who=label)
        ok("PAID invisible to every role")

        # ── RETURNED — preparer reclaims action; chain still sees the PR ─
        section("7) RETURNED — preparer needs action; everyone with project access still sees it")
        pr2 = PaymentRequisition(
            project_id=proj.id, pr_no=2, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Return-path PR",
        )
        db.add(pr2); await db.flush()
        await pr_chain.create_chain(db, pr2, accountant)
        await db.flush()
        cs = await pr_chain.current_step(db, pr2)
        await pr_chain.return_to_preparer(db, pr2, cs, audit, "Missing GST")
        await db.flush()
        if pr2.status != PRStatus.RETURNED:
            fail(f"expected RETURNED, got {pr2.status.value}")
        for u, label in [(accountant, "accountant"), (audit, "audit"), (ep, "ep"),
                         (accounts, "accounts_team"), (fc, "finance_controller"),
                         (ceo, "ceo"), (producer, "producer")]:
            await _assert_visible(db, u, pr2, who=label)
        await _assert_action(db, accountant, pr2, who="accountant (preparer)")
        for u, label in [(audit, "audit"), (ep, "ep"), (accounts, "accounts_team"),
                         (fc, "finance_controller"), (ceo, "ceo"), (producer, "producer")]:
            await _assert_no_action(db, u, pr2, who=label)
        ok("RETURNED visible to all; only preparer requires action")

        # ── Bug-1 regression: AT user with no ProjectAssignment still sees the PR ─
        section("8) Regression — Account's Team user without ProjectAssignment still sees PRs (Bug-1)")
        # The seeded AT user (or our test AT) does NOT have an assignment for this
        # project — we deliberately skipped it above. They must still see the PR.
        assignment = (await db.execute(
            select(ProjectAssignment)
            .where(ProjectAssignment.user_id == accounts.id)
            .where(ProjectAssignment.project_id == proj.id)
        )).scalar_one_or_none()
        if assignment is not None:
            fail(f"test setup error: AT user has a ProjectAssignment they shouldn't")
        await _assert_visible(db, accounts, pr2, who="accounts_team (no assignment)")
        ok("AT without ProjectAssignment sees PRs — Bug-1 fix verified")

        await db.rollback()
        print(f"\n  {DIM}(test data rolled back — no persistent changes){RESET}")

    print(f"\n{GREEN}ALL ASSERTIONS PASSED — unified inbox works.{RESET}\n")


if __name__ == "__main__":
    asyncio.run(main())
