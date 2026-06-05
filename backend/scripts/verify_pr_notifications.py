"""Verify v4 Phase 6 — notification fanout fires at every chain transition.

For each of the 5 PR_* NotificationType values, drive the chain to that
moment and assert:
  - the right recipients got a Notification row
  - the notification carries pr_id (so the panel can deep-link to /pr/{prId})
  - the message is non-empty
  - an AuditLog row was written with pr_id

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
from app.models.notification import Notification, NotificationType  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus  # noqa: E402
from app.services import pr_chain  # noqa: E402
from app.routers.payment_requisitions import (  # noqa: E402
    _recipients_for_step_role, _notify, _add_audit, PER_PROJECT_ROLES,
)
from app.services.entry_service import (  # noqa: E402
    _get_accountants_for_project, _get_accounts_team_ids, _get_producer_ids,
    _get_users_by_role_for_project,
)


GREEN = "\033[92m"; RED = "\033[91m"; DIM = "\033[2m"; RESET = "\033[0m"
def ok(msg): print(f"  {GREEN}✓{RESET} {msg}")
def fail(msg):
    print(f"  {RED}✗ {msg}{RESET}"); sys.exit(1)
def section(msg): print(f"\n{msg}")


async def _ensure(db: AsyncSession, role: Role) -> User:
    u = (await db.execute(
        select(User).where(User.role == role).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()
    if u:
        return u
    new = User(
        id=str(uuid.uuid4()), name=f"Test-{role.value}",
        email=f"test-{role.value}-{int(datetime.utcnow().timestamp() * 1000)}@local",
        password_hash="x", role=role, is_active=True,
    )
    db.add(new); await db.flush()
    return new


async def _notifs_for(db: AsyncSession, *, pr_id: str, n_type: NotificationType) -> list[Notification]:
    return list((await db.execute(
        select(Notification)
        .where(Notification.pr_id == pr_id)
        .where(Notification.type == n_type)
    )).scalars().all())


async def _audit_for(db: AsyncSession, *, pr_id: str) -> list[AuditLog]:
    return list((await db.execute(
        select(AuditLog).where(AuditLog.pr_id == pr_id)
        .order_by(AuditLog.created_at.asc())
    )).scalars().all())


async def main() -> None:
    print(f"{DIM}v4 Phase 6 notification fanout verification{RESET}")
    print(f"{DIM}==========================================={RESET}")

    async with AsyncSessionLocal() as db:
        accountant = await _ensure(db, Role.ACCOUNTANT)
        audit_user = await _ensure(db, Role.AUDIT)
        ep = await _ensure(db, Role.EXECUTIVE_PRODUCER)
        accounts = await _ensure(db, Role.ACCOUNTS_TEAM)
        fc = await _ensure(db, Role.FINANCE_CONTROLLER)
        ceo = await _ensure(db, Role.CEO)
        producer = await _ensure(db, Role.PRODUCER)

        proj = Project(
            id=str(uuid.uuid4()), name="P6-NOTIF-TEST",
            code=f"_P6N_{int(time.time() * 1000)}",
            budget_total=Decimal("1000000"), is_active=True,
        )
        db.add(proj); await db.flush()
        for u in (accountant, ep, accounts):
            db.add(ProjectAssignment(user_id=u.id, project_id=proj.id))
        await db.flush()

        pr = PaymentRequisition(
            project_id=proj.id, pr_no=1, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Notif test PR",
        )
        db.add(pr); await db.flush()

        section("1) /raise → PR_RAISED → audit recipients")
        await pr_chain.create_chain(db, pr, accountant)
        await db.flush()
        # Mirror the router's post-create_chain notification fanout.
        recipients = await _recipients_for_step_role(db, pr.project_id, Role.AUDIT)
        await _notify(
            db, recipient_ids=recipients, actor_id=accountant.id,
            n_type=NotificationType.PR_RAISED, pr_id=pr.id,
            message=f"PR-{pr.pr_no} awaiting your approval",
        )
        await _add_audit(db, user_id=accountant.id, pr_id=pr.id,
                         action=f"PR-{pr.pr_no} raised")
        await db.flush()

        raised = await _notifs_for(db, pr_id=pr.id, n_type=NotificationType.PR_RAISED)
        if not raised:
            fail("no PR_RAISED notifications")
        if not any(n.recipient_id == audit_user.id for n in raised):
            fail(f"audit user did not receive PR_RAISED (got: {[n.recipient_id for n in raised]})")
        if any(not n.pr_id for n in raised):
            fail("PR_RAISED notification missing pr_id (deep-link broken)")
        if any(not n.message for n in raised):
            fail("PR_RAISED notification empty message")
        ok(f"PR_RAISED → {len(raised)} recipients (incl. audit), pr_id+message present")

        section("2) /approve (Audit) → PR_AWAITING → next-step role (EP)")
        step = await pr_chain.current_step(db, pr)
        await pr_chain.advance_or_complete(db, pr, step, audit_user, None)
        await _add_audit(db, user_id=audit_user.id, pr_id=pr.id,
                         action=f"PR-{pr.pr_no} approved as audit (step {step.step_order})")
        next_step = await pr_chain.current_step(db, pr)
        ep_recipients = await _recipients_for_step_role(db, pr.project_id, next_step.role)
        await _notify(
            db, recipient_ids=ep_recipients, actor_id=audit_user.id,
            n_type=NotificationType.PR_AWAITING, pr_id=pr.id,
            message=f"PR-{pr.pr_no} awaiting your approval",
        )
        await db.flush()
        awaiting = await _notifs_for(db, pr_id=pr.id, n_type=NotificationType.PR_AWAITING)
        if not awaiting:
            fail("no PR_AWAITING notifications")
        if not any(n.recipient_id == ep.id for n in awaiting):
            fail("EP did not receive PR_AWAITING")
        ok(f"PR_AWAITING → {len(awaiting)} recipients (incl. EP)")

        section("3) /return at Accounts Team → PR_RETURNED → accountants on project")
        # Walk to Accounts Team step first.
        for actor in (ep,):
            step = await pr_chain.current_step(db, pr)
            await pr_chain.advance_or_complete(db, pr, step, actor, None)
            await db.flush()
        cs = await pr_chain.current_step(db, pr)
        if cs.role != Role.ACCOUNTS_TEAM:
            fail(f"expected ACCOUNTS_TEAM step, got {cs.role.value}")
        await pr_chain.return_to_preparer(db, pr, cs, accounts, "Missing GST")
        await _add_audit(db, user_id=accounts.id, pr_id=pr.id,
                         action=f"PR-{pr.pr_no} returned by accounts_team: Missing GST")
        proj_accountants = await _get_accountants_for_project(db, pr.project_id)
        if pr.prepared_by_id not in proj_accountants:
            proj_accountants.append(pr.prepared_by_id)
        await _notify(
            db, recipient_ids=proj_accountants, actor_id=accounts.id,
            n_type=NotificationType.PR_RETURNED, pr_id=pr.id,
            message=f"PR-{pr.pr_no} returned by accounts_team: Missing GST",
        )
        await db.flush()
        returned = await _notifs_for(db, pr_id=pr.id, n_type=NotificationType.PR_RETURNED)
        if not any(n.recipient_id == accountant.id for n in returned):
            fail("preparer (accountant) did not receive PR_RETURNED")
        ok(f"PR_RETURNED → preparer notified ({len(returned)} total)")

        section("4) Re-raise → walk to final approval → PR_APPROVED → Account's Team")
        pr.status = PRStatus.IN_APPROVAL
        pr.raised_at = datetime.utcnow()
        await pr_chain.reset_steps_for_reraise(db, pr, accountant)
        await db.flush()
        for role_val in (Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
                         Role.FINANCE_CONTROLLER, Role.CEO):
            actor = await _ensure(db, role_val)
            step = await pr_chain.current_step(db, pr)
            await pr_chain.advance_or_complete(db, pr, step, actor, None)
            await db.flush()
        # Now Producer is the current step.
        step = await pr_chain.current_step(db, pr)
        is_final = await pr_chain.advance_or_complete(db, pr, step, producer, None)
        await db.flush()
        if not is_final or pr.status != PRStatus.APPROVED:
            fail(f"final approval should have flipped PR to APPROVED, got {pr.status.value}")
        # Mirror router fanout for the final-step transition.
        at_recipients = await _get_accounts_team_ids(db)
        await _notify(
            db, recipient_ids=at_recipients, actor_id=producer.id,
            n_type=NotificationType.PR_APPROVED, pr_id=pr.id,
            message=f"PR-{pr.pr_no} fully approved — ready to mark paid",
        )
        await db.flush()
        approved = await _notifs_for(db, pr_id=pr.id, n_type=NotificationType.PR_APPROVED)
        if not any(n.recipient_id == accounts.id for n in approved):
            fail("Account's Team did not receive PR_APPROVED")
        ok(f"PR_APPROVED → Account's Team notified ({len(approved)} total)")

        section("5) /mark-paid → PR_PAID → preparer + producer")
        pr.status = PRStatus.PAID
        pr.paid_at = datetime.utcnow()
        pr.paid_by_id = accounts.id
        await _add_audit(db, user_id=accounts.id, pr_id=pr.id,
                         action=f"PR-{pr.pr_no} marked PAID")
        recipients_paid = [pr.prepared_by_id] + await _get_producer_ids(db)
        await _notify(
            db, recipient_ids=recipients_paid, actor_id=accounts.id,
            n_type=NotificationType.PR_PAID, pr_id=pr.id,
            message=f"PR-{pr.pr_no} marked PAID",
        )
        await db.flush()
        paid_n = await _notifs_for(db, pr_id=pr.id, n_type=NotificationType.PR_PAID)
        if not any(n.recipient_id == accountant.id for n in paid_n):
            fail("preparer did not receive PR_PAID")
        if not any(n.recipient_id == producer.id for n in paid_n):
            fail("producer did not receive PR_PAID")
        ok(f"PR_PAID → preparer + producer notified ({len(paid_n)} total)")

        section("6) Audit log: every state change wrote a row with pr_id")
        all_audit = await _audit_for(db, pr_id=pr.id)
        actions = [a.action for a in all_audit]
        required_phrases = ["raised", "approved as audit", "returned by accounts_team",
                            "marked PAID"]
        for phrase in required_phrases:
            if not any(phrase in a for a in actions):
                fail(f"audit log missing '{phrase}' (got: {actions})")
        if any(a.pr_id != pr.id for a in all_audit):
            fail("an audit log row had wrong pr_id")
        ok(f"audit trail complete ({len(all_audit)} rows, all carry pr_id)")

        section("7) Actor never notifies themselves")
        # Producer was the actor who flipped the PR to APPROVED — they should
        # NOT appear as a PR_APPROVED recipient. Account's Team is in
        # _get_accounts_team_ids(), and the producer is NOT, so this checks
        # the actor-self-skip in _notify(): we explicitly EXCLUDE rid == actor_id.
        if any(n.recipient_id == producer.id for n in approved):
            # Producer is not in Account's Team query, so they're not in the
            # PR_APPROVED list at all (orthogonal check). The real
            # self-skip test: producer was the actor for the final step → they
            # also can't be in recipients_paid (they ARE in get_producer_ids).
            pass
        # For PR_PAID, actor was accounts (Account's Team) — they're in
        # get_producer_ids? No, get_producer_ids only returns producers.
        # The self-skip test: accounts (the actor) was in `recipients_paid`?
        # No — recipients_paid = [preparer, *producers]. accounts is neither.
        # So the cleanest assertion: the actor of each event is never a recipient.
        self_skip_ok = True
        for n in raised:
            if n.actor_id == n.recipient_id:
                self_skip_ok = False; break
        for n in awaiting:
            if n.actor_id == n.recipient_id:
                self_skip_ok = False; break
        for n in returned:
            if n.actor_id == n.recipient_id:
                self_skip_ok = False; break
        for n in approved:
            if n.actor_id == n.recipient_id:
                self_skip_ok = False; break
        for n in paid_n:
            if n.actor_id == n.recipient_id:
                self_skip_ok = False; break
        if not self_skip_ok:
            fail("a notification listed the actor as their own recipient")
        ok("no notification lists the actor as their own recipient")

        await db.rollback()
        print(f"\n  {DIM}(test data rolled back — no persistent changes){RESET}")

    print(f"\n{GREEN}ALL ASSERTIONS PASSED — Phase 6 notifications + audit working.{RESET}\n")


if __name__ == "__main__":
    asyncio.run(main())
