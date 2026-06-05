"""Verify v4 Phase 5 — PR sheet XLSX export + entry immutability after PAID.

Scenarios:

  1. Build the PR sheet workbook for an IN_APPROVAL PR — confirm it opens as
     a valid xlsx and contains the PR number + at least one signature box.
  2. Walk the same PR to APPROVED → PAID. After PAID, any attempt to mutate
     an attached line-item entry must raise HTTPException(400).
  3. Detached entries are unaffected — only line items of a PAID PR lock.

Throwaway test data rolled back at the end.
"""
import asyncio
import io
import sys
from datetime import date, datetime
from decimal import Decimal
import uuid, time
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from openpyxl import load_workbook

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
from app.models.payment_requisition import PaymentRequisition, PRType, PRStatus  # noqa: E402
from app.services import pr_chain  # noqa: E402
from app.services.excel_service import build_pr_sheet_workbook_xlsx  # noqa: E402
from sqlalchemy.orm import selectinload  # noqa: E402
from app.routers.entries import _assert_pr_allows_line_item_edit  # noqa: E402
from fastapi import HTTPException  # noqa: E402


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


async def _load_pr_full(db: AsyncSession, pr_id: str) -> PaymentRequisition:
    return (await db.execute(
        select(PaymentRequisition)
        .options(
            selectinload(PaymentRequisition.steps).selectinload(__import__('app.models.pr_approval_step', fromlist=['PRApprovalStep']).PRApprovalStep.approver),
            selectinload(PaymentRequisition.line_items),
            selectinload(PaymentRequisition.prepared_by),
            selectinload(PaymentRequisition.paid_by),
        )
        .where(PaymentRequisition.id == pr_id)
    )).scalar_one()


async def main() -> None:
    print(f"{DIM}v4 Phase 5 export + lock verification{RESET}")
    print(f"{DIM}====================================={RESET}")

    async with AsyncSessionLocal() as db:
        accountant = await _ensure(db, Role.ACCOUNTANT)
        for r in (Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
                  Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER):
            await _ensure(db, r)

        proj = Project(
            id=str(uuid.uuid4()), name="PHASE5-TEST",
            code=f"_P5_{int(time.time() * 1000)}",
            production_house_name="Acme Productions",
            budget_total=Decimal("1000000"), is_active=True,
        )
        db.add(proj)
        await db.flush()
        db.add(ProjectAssignment(user_id=accountant.id, project_id=proj.id))
        for r in (Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM):
            u = await _ensure(db, r)
            db.add(ProjectAssignment(user_id=u.id, project_id=proj.id))
        await db.flush()

        section("1) Create VENDOR PR with 2 entries, raise, build xlsx")
        e1 = Entry(
            project_id=proj.id, entry_number=1, entry_date=date.today(),
            vendor_name="V-1", category="Production Design",
            description="Set props", department="Art",
            head_of_expense="Production Design", sub_head_of_expense="Set",
            total_bill_amount=Decimal("50000"), amount_to_be_paid=Decimal("45000"),
            gst_amount=Decimal("8100"), tds_amount=Decimal("900"),
            payment_mode=PaymentMode.BANK_TRANSFER, status=EntryStatus.PENDING,
            created_by_id=accountant.id,
        )
        e2 = Entry(
            project_id=proj.id, entry_number=2, entry_date=date.today(),
            vendor_name="V-2", category="Catering",
            description="Unit lunch — Wed", department="Catering",
            head_of_expense="Catering", sub_head_of_expense="Unit Lunch",
            total_bill_amount=Decimal("30000"), amount_to_be_paid=Decimal("30000"),
            payment_mode=PaymentMode.CASH, status=EntryStatus.PENDING,
            created_by_id=accountant.id,
        )
        db.add(e1); db.add(e2); await db.flush()

        pr = PaymentRequisition(
            project_id=proj.id, pr_no=1, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="Phase-5 export test",
        )
        db.add(pr); await db.flush()
        e1.payment_req_id = pr.id; e1.payment_req_no = 1
        e2.payment_req_id = pr.id; e2.payment_req_no = 1
        await pr_chain.create_chain(db, pr, accountant)
        await db.flush()

        full = await _load_pr_full(db, pr.id)
        blob = build_pr_sheet_workbook_xlsx(full, proj, None)
        if not blob or len(blob) < 1000:
            fail(f"xlsx blob too small ({len(blob) if blob else 0} bytes)")
        wb = load_workbook(io.BytesIO(blob))
        ws = wb.active
        text_blob = " ".join(str(c.value) for row in ws.iter_rows() for c in row if c.value)
        if "PAYMENT REQUISITION No - 001" not in text_blob:
            fail("xlsx missing PR-001 header")
        if accountant.name not in text_blob:
            fail(f"xlsx missing preparer name '{accountant.name}'")
        if "Set props" not in text_blob:
            fail("xlsx missing first line item description")
        if "Pending" not in text_blob:
            fail("xlsx missing signature status (Pending for un-approved steps)")
        ok(f"xlsx built ({len(blob)} bytes) — header + line items + chain footer all present")

        section("2) Walk chain to APPROVED → mark PAID")
        for role_val in (Role.AUDIT, Role.EXECUTIVE_PRODUCER, Role.ACCOUNTS_TEAM,
                         Role.FINANCE_CONTROLLER, Role.CEO, Role.PRODUCER):
            actor = await _ensure(db, role_val)
            step = await pr_chain.current_step(db, pr)
            await pr_chain.advance_or_complete(db, pr, step, actor, None)
            await db.flush()
        if pr.status != PRStatus.APPROVED:
            fail(f"expected APPROVED, got {pr.status.value}")
        accounts = await _ensure(db, Role.ACCOUNTS_TEAM)
        pr.status = PRStatus.PAID
        pr.paid_at = datetime.utcnow()
        pr.paid_by_id = accounts.id
        await db.flush()
        ok("PR transitioned through APPROVED → PAID")

        section("3) Edits on locked line-item entries are rejected")
        # Re-fetch e1 so the relationship to the now-PAID PR is visible.
        await db.refresh(e1)
        try:
            await _assert_pr_allows_line_item_edit(db, e1)
            fail("guard did not raise for a PAID-PR line-item entry")
        except HTTPException as exc:
            if exc.status_code != 400:
                fail(f"expected 400, got {exc.status_code}")
            if "PR-1" not in exc.detail and "locked" not in exc.detail.lower():
                fail(f"unexpected detail: {exc.detail!r}")
            ok(f"PAID-locked entry rejected with 400: {exc.detail!r}")

        section("4) Detached / unrelated entries are unaffected")
        e3 = Entry(
            project_id=proj.id, entry_number=3, entry_date=date.today(),
            vendor_name="V-3", category="Misc", description="Independent vendor",
            head_of_expense="Misc", sub_head_of_expense="Misc",
            total_bill_amount=Decimal("5000"), amount_to_be_paid=Decimal("5000"),
            payment_mode=PaymentMode.UPI, status=EntryStatus.PENDING,
            created_by_id=accountant.id,
        )
        db.add(e3); await db.flush()
        # No payment_req_id → guard is a no-op.
        await _assert_pr_allows_line_item_edit(db, e3)
        ok("entry with no parent PR not locked")

        section("4b) In-flight PR (IN_APPROVAL) — guard rejects with 'Recall' hint")
        # Build a fresh IN_APPROVAL PR with a line item, confirm the new guard
        # tells the caller to recall instead of just saying "locked".
        e_flight = Entry(
            project_id=proj.id, entry_number=10, entry_date=date.today(),
            vendor_name="V-10", category="Misc", description="Mid-chain entry",
            head_of_expense="Misc", sub_head_of_expense="Misc",
            total_bill_amount=Decimal("3000"), amount_to_be_paid=Decimal("3000"),
            payment_mode=PaymentMode.CASH, status=EntryStatus.PENDING,
            created_by_id=accountant.id,
        )
        db.add(e_flight); await db.flush()
        pr_flight = PaymentRequisition(
            project_id=proj.id, pr_no=2, pr_type=PRType.VENDOR_PAYMENT,
            prepared_by_id=accountant.id, status=PRStatus.IN_APPROVAL,
            raised_at=datetime.utcnow(), title="In-flight guard test",
        )
        db.add(pr_flight); await db.flush()
        e_flight.payment_req_id = pr_flight.id
        await db.flush()
        try:
            await _assert_pr_allows_line_item_edit(db, e_flight)
            fail("guard did not raise for an IN_APPROVAL-PR line item")
        except HTTPException as exc:
            if exc.status_code != 400:
                fail(f"expected 400, got {exc.status_code}")
            if "Recall" not in exc.detail:
                fail(f"in-flight rejection should hint 'Recall', got: {exc.detail!r}")
            ok(f"IN_APPROVAL entry rejected with 'Recall' hint: {exc.detail!r}")

        section("5) Re-render xlsx after PAID — sees the paid stamp")
        full2 = await _load_pr_full(db, pr.id)
        blob2 = build_pr_sheet_workbook_xlsx(full2, proj, None)
        wb2 = load_workbook(io.BytesIO(blob2))
        ws2 = wb2.active
        text2 = " ".join(str(c.value) for row in ws2.iter_rows() for c in row if c.value)
        if "PAID on" not in text2:
            fail("post-paid xlsx missing 'PAID on' stamp")
        if "✓ Approved" not in text2:
            fail("post-paid xlsx should mark approved steps with ✓")
        ok("paid xlsx carries the paid stamp + approved-step ticks")

        await db.rollback()
        print(f"\n  {DIM}(test data rolled back — no persistent changes){RESET}")

    print(f"\n{GREEN}ALL ASSERTIONS PASSED — Phase 5 export + lock working.{RESET}\n")


if __name__ == "__main__":
    asyncio.run(main())
