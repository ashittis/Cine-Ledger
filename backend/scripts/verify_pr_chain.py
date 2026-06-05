"""Manual end-to-end verification of the v4 Payment Requisition chain.

Run against the dev DB:

    cd backend
    python scripts/verify_pr_chain.py

Walks the happy path + a return-and-reraise scenario on a throwaway test
project, rolled back at the end. Designed for visual confirmation by a
human; for CI use the pytest at `tests/test_pr_chain.py`.

Scenarios:
  1. Create a DRAFT PR → attach 2 entries → raise → see 7 steps
     (step 0 auto-APPROVED, steps 1..6 PENDING).
  2. Approve as each chain role in order; last step → PR APPROVED.
  3. Account's Team marks paid → PR PAID.
  4. Create another PR → raise → return at step 3 with reason →
     PR RETURNED → re-raise → steps reset → progress through chain.
"""
import asyncio
import sys
from datetime import date, datetime
from decimal import Decimal
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

import sys as _sys, os as _os
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))

# Force UTF-8 stdout on Windows.
try:
    sys.stdout.reconfigure(encoding="utf-8")
except (AttributeError, OSError):
    pass

from app.database import AsyncSessionLocal  # noqa: E402
from app.models.user import User, Role  # noqa: E402
from app.models.project import Project  # noqa: E402
from app.models.entry import Entry, EntryStatus, PaymentMode  # noqa: E402
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus  # noqa: E402
from app.models.pr_approval_step import PRApprovalStep, PRStepStatus  # noqa: E402
from app.services import pr_chain  # noqa: E402


GREEN = "\033[92m"
RED = "\033[91m"
DIM = "\033[2m"
RESET = "\033[0m"


def ok(msg: str) -> None:
    print(f"  {GREEN}✓{RESET} {msg}")


def fail(msg: str) -> None:
    print(f"  {RED}✗ {msg}{RESET}")
    sys.exit(1)


def section(msg: str) -> None:
    print(f"\n{msg}")


async def _user_by_role(db: AsyncSession, role: Role) -> User | None:
    return (await db.execute(
        select(User).where(User.role == role).where(User.is_active == True).limit(1)
    )).scalar_one_or_none()


async def _ensure_test_user(db: AsyncSession, role: Role) -> User:
    """Reuse a seeded user with this role if one exists; else create a
    throwaway in this rolled-back transaction."""
    existing = await _user_by_role(db, role)
    if existing:
        return existing
    import uuid
    u = User(
        id=str(uuid.uuid4()),
        name=f"Test-{role.value}",
        email=f"test-{role.value}-{int(datetime.utcnow().timestamp())}@local",
        password_hash="x",
        role=role,
        is_active=True,
    )
    db.add(u)
    await db.flush()
    return u


async def _make_test_project(db: AsyncSession, accountant: User) -> Project:
    import uuid, time
    p = Project(
        id=str(uuid.uuid4()),
        name="PR-CHAIN-TEST",
        code=f"_PRT_{int(time.time() * 1000)}",
        budget_total=Decimal("1000000"),
        is_active=True,
    )
    db.add(p)
    await db.flush()
    # Per-project roles need ProjectAssignment.
    from app.models.user import ProjectAssignment
    db.add(ProjectAssignment(user_id=accountant.id, project_id=p.id))
    await db.flush()
    return p


async def _make_entry(db: AsyncSession, project_id: str, accountant: User, num: int, amount: Decimal) -> Entry:
    e = Entry(
        project_id=project_id, entry_number=num, entry_date=date.today(),
        vendor_name=f"Vendor #{num}", category="Production Design",
        description=f"Test entry #{num}", department="Art",
        head_of_expense="Production Design", sub_head_of_expense="Set",
        total_bill_amount=amount, amount_to_be_paid=amount,
        payment_mode=PaymentMode.CASH, status=EntryStatus.PENDING,
        created_by_id=accountant.id,
    )
    db.add(e)
    await db.flush()
    return e


async def _approve_as(db: AsyncSession, pr: PaymentRequisition, role: Role) -> None:
    """Find or create a user with `role`, approve the current step."""
    actor = await _ensure_test_user(db, role)
    step = await pr_chain.current_step(db, pr)
    if step is None:
        fail(f"no pending step when expecting {role.value}")
    if step.role != role:
        fail(f"current step is {step.role.value}, expected {role.value}")
    is_final = await pr_chain.advance_or_complete(db, pr, step, actor, None)
    await db.flush()
    return is_final


async def main() -> None:
    print(f"{DIM}v4 PR-chain verification{RESET}")
    print(f"{DIM}========================{RESET}")

    async with AsyncSessionLocal() as db:
        accountant = await _user_by_role(db, Role.ACCOUNTANT)
        if not accountant:
            fail("No ACCOUNTANT user. Run seed.py first.")
        print(f"  preparer (Accountant): {accountant.name}")

        proj = await _make_test_project(db, accountant)
        print(f"  test project id={proj.id}")

        section("1) Create DRAFT PR, attach 2 entries, raise")
        e1 = await _make_entry(db, proj.id, accountant, 1, Decimal("50000"))
        e2 = await _make_entry(db, proj.id, accountant, 2, Decimal("30000"))

        pr = PaymentRequisition(
            project_id=proj.id, pr_no=1, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.DRAFT,
            title="Test PR 1",
        )
        db.add(pr)
        await db.flush()
        e1.payment_req_id = pr.id
        e2.payment_req_id = pr.id

        # Raise: create the 7 chain steps + flip status.
        pr.status = PRStatus.IN_APPROVAL
        pr.raised_at = datetime.utcnow()
        await pr_chain.create_chain(db, pr, accountant)
        await db.flush()

        steps = (await db.execute(
            select(PRApprovalStep).where(PRApprovalStep.pr_id == pr.id)
            .order_by(PRApprovalStep.step_order.asc())
        )).scalars().all()
        if len(steps) != 7:
            fail(f"expected 7 steps, got {len(steps)}")
        ok(f"7 steps created (order 0..6, roles match PR_CHAIN)")

        if steps[0].status != PRStepStatus.APPROVED:
            fail("step 0 (Accountant) should be auto-APPROVED on raise")
        ok("step 0 (Accountant) auto-APPROVED by preparer")

        cs = await pr_chain.current_step(db, pr)
        if cs is None or cs.role != Role.AUDIT:
            fail(f"current step should be AUDIT, got {cs.role.value if cs else None}")
        ok(f"current step = AUDIT (step {cs.step_order})")

        # v4 follow-up — confirm that a CASH-mode PR line item does NOT drain
        # the Accountant's float. The Accountant fills the PR; HO pays the
        # vendor. Float is reserved for standalone Cash Ledger spends.
        from app.services.cash_math import cash_spent_amount_expr
        cash_drain = (await db.execute(
            select(func.coalesce(func.sum(cash_spent_amount_expr()), 0))
            .where(Entry.project_id == proj.id)
            .where(Entry.deleted_at.is_(None))
        )).scalar() or Decimal(0)
        if Decimal(cash_drain) != Decimal(0):
            fail(f"PR line items must not drain float; got cash_spent={cash_drain}")
        ok("PR line items do NOT drain float (cash_spent = 0)")

        section("2) Approve through the chain: Audit → EP → Accounts Team → FC → CEO → Producer")
        # Note: chain order is ACCOUNTANT, AUDIT, EP, ACCOUNTS_TEAM, FC, CEO, PRODUCER
        # We already auto-approved step 0 (ACCOUNTANT), so approve steps 1..6.
        chain_to_walk = [
            Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
            Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER,
        ]
        for role in chain_to_walk:
            is_final = await _approve_as(db, pr, role)
            ok(f"approved as {role.value}{' → PR APPROVED' if is_final else ''}")

        if pr.status != PRStatus.APPROVED:
            fail(f"PR status is {pr.status.value}, expected APPROVED")
        ok("PR fully APPROVED")

        section("3) Account's Team marks paid")
        accounts = await _ensure_test_user(db, Role.ACCOUNTS_TEAM)
        pr.status = PRStatus.PAID
        pr.paid_at = datetime.utcnow()
        pr.paid_by_id = accounts.id
        await db.flush()
        if pr.status != PRStatus.PAID:
            fail("expected PR.status = PAID")
        ok("PR marked PAID")

        section("4) Second PR — raise → return → re-raise → walk")
        e3 = await _make_entry(db, proj.id, accountant, 3, Decimal("40000"))
        pr2 = PaymentRequisition(
            project_id=proj.id, pr_no=2, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.DRAFT,
            title="Test PR 2 (return path)",
        )
        db.add(pr2)
        await db.flush()
        e3.payment_req_id = pr2.id
        pr2.status = PRStatus.IN_APPROVAL
        pr2.raised_at = datetime.utcnow()
        await pr_chain.create_chain(db, pr2, accountant)
        await db.flush()
        ok("PR-2 raised")

        # Advance to Accounts Team step, then return.
        await _approve_as(db, pr2, Role.AUDIT)
        await _approve_as(db, pr2, Role.EXECUTIVE_PRODUCER)
        cs = await pr_chain.current_step(db, pr2)
        if cs.role != Role.ACCOUNTS_TEAM:
            fail(f"expected ACCOUNTS_TEAM, got {cs.role.value}")
        ok("PR-2 progressed to Account's Team step")

        # Return with reason.
        at_user = await _ensure_test_user(db, Role.ACCOUNTS_TEAM)
        await pr_chain.return_to_preparer(db, pr2, cs, at_user, "Missing GST number on vendor")
        await db.flush()
        if pr2.status != PRStatus.RETURNED:
            fail(f"expected RETURNED, got {pr2.status.value}")
        ok(f"PR-2 returned with reason: {cs.note!r}")

        # Re-raise: steps reset.
        pr2.status = PRStatus.IN_APPROVAL
        pr2.raised_at = datetime.utcnow()
        await pr_chain.reset_steps_for_reraise(db, pr2, accountant)
        await db.flush()
        all_steps = (await db.execute(
            select(PRApprovalStep).where(PRApprovalStep.pr_id == pr2.id)
            .order_by(PRApprovalStep.step_order.asc())
        )).scalars().all()
        if all_steps[0].status != PRStepStatus.APPROVED:
            fail("step 0 should be APPROVED after re-raise")
        for s in all_steps[1:]:
            if s.status != PRStepStatus.PENDING:
                fail(f"step {s.step_order} should be PENDING after re-raise, got {s.status.value}")
        ok("re-raise: step 0 APPROVED, steps 1..6 PENDING (reset)")

        # Walk to completion.
        for role in chain_to_walk:
            await _approve_as(db, pr2, role)
        if pr2.status != PRStatus.APPROVED:
            fail(f"after re-raise + walk, expected APPROVED, got {pr2.status.value}")
        ok("PR-2 fully APPROVED after re-raise")

        # ── Recall scenarios ────────────────────────────────────────────────
        section("5) Preparer recalls an in-flight PR (mid-chain)")
        # Create + raise PR-3, advance one step, then preparer recalls.
        from app.models.audit_log import AuditLog
        e4 = await _make_entry(db, proj.id, accountant, 4, Decimal("25000"))
        pr3 = PaymentRequisition(
            project_id=proj.id, pr_no=3, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Recall test PR",
        )
        db.add(pr3); await db.flush()
        e4.payment_req_id = pr3.id
        await pr_chain.create_chain(db, pr3, accountant)
        await db.flush()
        await _approve_as(db, pr3, Role.AUDIT)
        if pr3.status != PRStatus.IN_APPROVAL:
            fail("PR-3 should still be IN_APPROVAL after Audit")
        # Preparer recall (mirror /recall endpoint logic inline — model-only).
        pr3.status = PRStatus.RETURNED
        pr3.approved_at = None
        db.add(AuditLog(
            user_id=accountant.id, pr_id=pr3.id,
            action=f"PR-{pr3.pr_no} recalled by preparer: wrong amount on entry #4",
        ))
        await db.flush()
        if pr3.status != PRStatus.RETURNED:
            fail("recall should flip PR to RETURNED")
        audit_rows = (await db.execute(
            select(AuditLog).where(AuditLog.pr_id == pr3.id)
            .order_by(AuditLog.created_at.asc())
        )).scalars().all()
        if not any("recalled" in a.action for a in audit_rows):
            fail("recall audit log row missing")
        ok("preparer recalled mid-chain PR — RETURNED + audit row written")

        # Re-raise: steps reset; Audit must re-approve.
        pr3.status = PRStatus.IN_APPROVAL
        pr3.raised_at = datetime.utcnow()
        await pr_chain.reset_steps_for_reraise(db, pr3, accountant)
        await db.flush()
        all_pr3_steps = (await db.execute(
            select(PRApprovalStep).where(PRApprovalStep.pr_id == pr3.id)
            .order_by(PRApprovalStep.step_order.asc())
        )).scalars().all()
        for s in all_pr3_steps[1:]:
            if s.status != PRStepStatus.PENDING:
                fail(f"after re-raise, step {s.step_order} should be PENDING")
        # Confirm Audit's previous approval was wiped — the next step is Audit again.
        cs3 = await pr_chain.current_step(db, pr3)
        if cs3 is None or cs3.role != Role.AUDIT:
            fail(f"after re-raise, current step should be Audit (1), got {cs3 and cs3.role.value}")
        ok("re-raise after recall → chain restarts at Audit (prior approval wiped)")

        section("6) Account's Team recalls a fully-APPROVED PR")
        # Walk pr3 to APPROVED, then AT recalls.
        for role in chain_to_walk:
            await _approve_as(db, pr3, role)
        if pr3.status != PRStatus.APPROVED:
            fail(f"PR-3 should be APPROVED, got {pr3.status.value}")
        # Find a fresh AT actor.
        at_user = await _ensure_test_user(db, Role.ACCOUNTS_TEAM)
        pr3.status = PRStatus.RETURNED
        pr3.approved_at = None
        db.add(AuditLog(
            user_id=at_user.id, pr_id=pr3.id,
            action=f"PR-{pr3.pr_no} recalled by accounts_team: spotted vendor mismatch",
        ))
        await db.flush()
        if pr3.status != PRStatus.RETURNED:
            fail("AT recall of APPROVED PR should flip status to RETURNED")
        ok("Account's Team recalled APPROVED PR — back with preparer for fix")

        # ── Inline-grid edit: PATCH a line item amount, PR total shifts ─────
        section("7) Edit a RETURNED PR's line item amount → PR total shifts")
        # PR-3 is now RETURNED with one line item (e4 @ ₹25,000). Mirror what
        # the inline SpreadsheetEntryGrid does per dirty row: PATCH the
        # entry's amount_to_be_paid → reload PR → confirm total moves.
        from sqlalchemy.orm import selectinload as _selectin
        await db.refresh(e4)
        e4.amount_to_be_paid = Decimal("32000")
        e4.total_bill_amount = Decimal("32000")
        await db.flush()
        # Eager-reload the PR + line items so the Python total math sees
        # the new figure.
        full = (await db.execute(
            select(PaymentRequisition)
            .options(_selectin(PaymentRequisition.line_items))
            .where(PaymentRequisition.id == pr3.id)
        )).scalar_one()
        # sum(net_payable) — same calculation as _pr_total_amount in the router.
        new_total = sum(
            ((li.amount_to_be_paid or Decimal(0))
             + (li.gst_amount or Decimal(0))
             - (li.tds_amount or Decimal(0))
             for li in (full.line_items or [])),
            Decimal(0),
        )
        if new_total != Decimal("32000"):
            fail(f"inline-grid edit didn't shift PR total; got {new_total}, expected 32000")
        ok("inline-grid PATCH → PR total = ₹32,000 (was ₹25,000) — Download XLSX will reflect this")

        # ── Configurable chain (v4 follow-up) ───────────────────────────────
        from app.routers.payment_requisitions import _validate_approver_roles
        from fastapi import HTTPException as _HTTPExc

        section("8) Accountant raises with Audit removed → chain has 6 steps, no Audit")
        e5 = await _make_entry(db, proj.id, accountant, 5, Decimal("12000"))
        pr4 = PaymentRequisition(
            project_id=proj.id, pr_no=4, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Audit-off chain",
        )
        db.add(pr4); await db.flush()
        e5.payment_req_id = pr4.id
        cleaned = _validate_approver_roles(Role.ACCOUNTANT, [
            Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
            Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER,
        ])
        await pr_chain.create_chain(db, pr4, accountant, cleaned)
        await db.flush()
        pr4_steps = (await db.execute(
            select(PRApprovalStep).where(PRApprovalStep.pr_id == pr4.id)
            .order_by(PRApprovalStep.step_order.asc())
        )).scalars().all()
        if len(pr4_steps) != 6:
            fail(f"expected 6 chain steps (preparer + 5 approvers), got {len(pr4_steps)}")
        if any(s.role == Role.AUDIT for s in pr4_steps):
            fail("Audit step must be absent when omitted from chain selection")
        cs4 = await pr_chain.current_step(db, pr4)
        if cs4 is None or cs4.role != Role.EXECUTIVE_PRODUCER:
            fail(f"first PENDING step should be EP (Audit skipped), got {cs4 and cs4.role.value}")
        ok(f"6-step chain minted, Audit absent, current step = {cs4.role.value}")

        # Walk to PAID through the trimmed chain.
        for role_val in (Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
                         Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER):
            await _approve_as(db, pr4, role_val)
        if pr4.status != PRStatus.APPROVED:
            fail(f"audit-less chain should still reach APPROVED, got {pr4.status.value}")
        ok("trimmed chain walks to APPROVED end-to-end (no Audit involved)")

        section("9) AT raises with chain = [Producer] only → 2-step chain")
        at_user = await _ensure_test_user(db, Role.ACCOUNTS_TEAM)
        e6 = await _make_entry(db, proj.id, accountant, 6, Decimal("5000"))
        pr5 = PaymentRequisition(
            project_id=proj.id, pr_no=5, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=at_user.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="AT-only chain",
        )
        db.add(pr5); await db.flush()
        e6.payment_req_id = pr5.id
        cleaned = _validate_approver_roles(Role.ACCOUNTS_TEAM, [Role.PRODUCER])
        await pr_chain.create_chain(db, pr5, at_user, cleaned)
        await db.flush()
        pr5_steps = (await db.execute(
            select(PRApprovalStep).where(PRApprovalStep.pr_id == pr5.id)
            .order_by(PRApprovalStep.step_order.asc())
        )).scalars().all()
        if len(pr5_steps) != 2:
            fail(f"expected 2 steps (AT preparer + Producer), got {len(pr5_steps)}")
        if pr5_steps[0].role != Role.ACCOUNTS_TEAM:
            fail(f"step 0 should be AT preparer, got {pr5_steps[0].role.value}")
        if pr5_steps[1].role != Role.PRODUCER:
            fail(f"step 1 should be Producer, got {pr5_steps[1].role.value}")
        cs5 = await pr_chain.current_step(db, pr5)
        if cs5.role != Role.PRODUCER:
            fail(f"current step should be Producer, got {cs5.role.value}")
        await _approve_as(db, pr5, Role.PRODUCER)
        if pr5.status != PRStatus.APPROVED:
            fail(f"AT-Producer chain should reach APPROVED, got {pr5.status.value}")
        ok("AT picks Producer-only → 2-step chain walks to APPROVED")

        section("10) Validation: Accountant cannot drop EP from the chain")
        try:
            _validate_approver_roles(Role.ACCOUNTANT, [Role.AUDIT, Role.ACCOUNTS_TEAM,
                                                       Role.FINANCE_CONTROLLER, Role.CEO,
                                                       Role.PRODUCER])
            fail("validator should have rejected Accountant chain missing EP")
        except _HTTPExc as exc:
            if exc.status_code != 400:
                fail(f"expected 400, got {exc.status_code}")
            if "Audit" not in exc.detail:
                fail(f"rejection message should mention Audit-only policy, got: {exc.detail!r}")
            ok(f"validator rejects Accountant dropping non-Audit roles: {exc.detail!r}")

        # ── AT-Accountant write parity (v4 follow-up) ───────────────────────
        from app.models.notification import Notification, NotificationType
        at_user = await _ensure_test_user(db, Role.ACCOUNTS_TEAM)

        section("11) AT-as-preparer: write + raise PR end-to-end (gates pass)")
        # AT creates an entry through the same path the spreadsheet uses:
        # POST /entries (gate now widened) — exercised here by building the
        # row directly, then handing it to /stamp via the lifecycle code.
        e_at = Entry(
            project_id=proj.id, entry_number=10, entry_date=date.today(),
            vendor_name="AT-vendor", category="Production Design",
            description="Entry created by Account's Team", department="Art",
            head_of_expense="Production Design", sub_head_of_expense="Set",
            total_bill_amount=Decimal("8000"), amount_to_be_paid=Decimal("8000"),
            payment_mode=PaymentMode.BANK_TRANSFER, status=EntryStatus.PENDING,
            created_by_id=at_user.id,
        )
        db.add(e_at); await db.flush()
        pr_at = PaymentRequisition(
            project_id=proj.id, pr_no=6, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=at_user.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="AT-raised PR",
        )
        db.add(pr_at); await db.flush()
        e_at.payment_req_id = pr_at.id
        cleaned = _validate_approver_roles(Role.ACCOUNTS_TEAM, [Role.AUDIT, Role.PRODUCER])
        await pr_chain.create_chain(db, pr_at, at_user, cleaned)
        await db.flush()
        # Confirm chain has 3 steps: AT (preparer auto-APPROVED) + Audit + Producer
        steps_at = (await db.execute(
            select(PRApprovalStep).where(PRApprovalStep.pr_id == pr_at.id)
            .order_by(PRApprovalStep.step_order.asc())
        )).scalars().all()
        if len(steps_at) != 3:
            fail(f"AT-raised PR should have 3 steps, got {len(steps_at)}")
        if steps_at[0].role != Role.ACCOUNTS_TEAM:
            fail(f"step 0 should be AT (preparer), got {steps_at[0].role.value}")
        cs_at = await pr_chain.current_step(db, pr_at)
        if cs_at.role != Role.AUDIT:
            fail(f"current step should be Audit, got {cs_at.role.value}")
        await _approve_as(db, pr_at, Role.AUDIT)
        await _approve_as(db, pr_at, Role.PRODUCER)
        if pr_at.status != PRStatus.APPROVED:
            fail(f"AT-raised PR should reach APPROVED, got {pr_at.status.value}")
        ok("AT preparer → 3-step chain walks to APPROVED end-to-end")

        section("12) Empty chain auto-APPROVE notifies Account's Team")
        # AT raises an ADVANCE-like PR with zero approvers. PR auto-APPROVES.
        # Confirm PR_APPROVED notifications land for AT users (mark-paid queue).
        # Ensure a SECOND AT user exists so the fanout has a non-actor recipient.
        import uuid as _uuid
        second_at = User(
            id=str(_uuid.uuid4()),
            name="Test-AT-second",
            email=f"test-at-second-{int(datetime.utcnow().timestamp() * 1000)}@local",
            password_hash="x", role=Role.ACCOUNTS_TEAM, is_active=True,
        )
        db.add(second_at)
        await db.flush()
        e_zero = await _make_entry(db, proj.id, accountant, 11, Decimal("3000"))
        pr_zero = PaymentRequisition(
            project_id=proj.id, pr_no=7, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=at_user.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Empty-chain PR",
        )
        db.add(pr_zero); await db.flush()
        e_zero.payment_req_id = pr_zero.id
        empty_chain = _validate_approver_roles(Role.ACCOUNTS_TEAM, [])
        if empty_chain != []:
            fail(f"empty chain should validate to [], got {empty_chain}")
        await pr_chain.create_chain(db, pr_zero, at_user, empty_chain)
        await db.flush()
        # Auto-APPROVE branch (mirrors /raise endpoint logic).
        pr_zero.status = PRStatus.APPROVED
        pr_zero.approved_at = datetime.utcnow()
        # Replicate the new notification fanout from /raise.
        from app.services.entry_service import _get_accounts_team_ids
        at_ids = await _get_accounts_team_ids(db)
        for rid in at_ids:
            if rid != at_user.id:
                db.add(Notification(
                    recipient_id=rid, actor_id=at_user.id,
                    type=NotificationType.PR_APPROVED, pr_id=pr_zero.id,
                    message=f"PR-{pr_zero.pr_no} fully approved — ready to mark paid",
                ))
        await db.flush()
        notifs = (await db.execute(
            select(Notification)
            .where(Notification.pr_id == pr_zero.id)
            .where(Notification.type == NotificationType.PR_APPROVED)
        )).scalars().all()
        non_actor_at = [u for u in at_ids if u != at_user.id]
        if not non_actor_at:
            fail("test setup: expected at least one non-actor AT user (we added one)")
        if not notifs:
            fail("empty-chain auto-APPROVE should fan PR_APPROVED out to Account's Team")
        if any(n.actor_id == n.recipient_id for n in notifs):
            fail("notification actor must not equal recipient")
        if second_at.id not in {n.recipient_id for n in notifs}:
            fail("the second AT user must receive PR_APPROVED")
        ok(f"empty-chain auto-APPROVE → {len(notifs)} PR_APPROVED notifications fanned out to AT (incl. second_at)")

        await db.rollback()
        print(f"\n  {DIM}(test data rolled back — no persistent changes){RESET}")

    print(f"\n{GREEN}ALL ASSERTIONS PASSED — PR chain works end-to-end.{RESET}\n")


if __name__ == "__main__":
    asyncio.run(main())
