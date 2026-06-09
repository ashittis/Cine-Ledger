"""Single source of truth for "how much did this entry spend".

The invariant this module enforces (read twice):

    The movie budget is reduced by ENTRIES THAT ARE LINE ITEMS OF A
    *PAID* PAYMENT REQUISITION. Drafts, in-flight PRs, non-PR entries
    (Accountant's Cash Ledger spends) and reconciliation breakdowns
    are informational only — they do NOT subtract from the movie budget.

Every aggregation site that asks "what has this project / category spent?"
must route through this module so the answer is identical everywhere. The
PR-paid filter is implemented as a correlated EXISTS subquery against the
payment_requisitions table so callers don't have to JOIN themselves.

For float / cash-in-hand figures, use `cash_math.cash_spent_amount_expr()`
instead — different plane, different invariants.
"""
from decimal import Decimal
from sqlalchemy import ColumnElement, case, select
from app.models.entry import Entry
from app.models.payment_requisition import PaymentRequisition, PRStatus


def entry_spend_amount_expr() -> ColumnElement[Decimal]:
    """BUDGET-PLANE spend (all payment modes). Use inside func.sum() for every
    aggregation that produces a budget / total_spent / burn / department figure.

    v4 follow-up — the budget reduces only when a PR is marked PAID:
      - rows flagged `is_advance_breakdown` return 0 (reconciliation overlay)
      - rows whose parent PR is not in PAID status return 0 (drafts and
        in-flight chain steps are *committed* but not yet *spent*)
      - non-PR entries (Cash Ledger spends, standalone drafts) return 0 —
        they don't reduce the movie budget at all (the user's "doesn't
        subtract from the total movie budget" rule).

    Plane A only — never add fund_releases.amount to this."""
    pr_paid = (
        select(1)
        .where(PaymentRequisition.id == Entry.payment_req_id)
        .where(PaymentRequisition.status == PRStatus.PAID)
        .correlate(Entry)
        .exists()
    )
    return case(
        (Entry.is_advance_breakdown.is_(True), Decimal(0)),
        (pr_paid, Entry.amount_to_be_paid + Entry.gst_amount - Entry.tds_amount),
        else_=Decimal(0),
    )


def entry_paid_base_amount_expr() -> ColumnElement[Decimal]:
    """Like `entry_spend_amount_expr()` but the BASE amount only — just
    `amount_to_be_paid`, EXCLUDING GST and TDS. Same PAID-PR gate.

    Used for the New-PR "Advanced / Paid Till Date" auto-fill, which must show
    how much principal has been paid to a vendor so far without the tax legs of
    prior bills inflating it."""
    pr_paid = (
        select(1)
        .where(PaymentRequisition.id == Entry.payment_req_id)
        .where(PaymentRequisition.status == PRStatus.PAID)
        .correlate(Entry)
        .exists()
    )
    return case(
        (Entry.is_advance_breakdown.is_(True), Decimal(0)),
        (pr_paid, Entry.amount_to_be_paid),
        else_=Decimal(0),
    )


def entry_spend_amount(entry: Entry) -> Decimal:
    """Python equivalent of entry_spend_amount_expr() for in-memory rows.
    Returns 0 unless this entry is a line item of a PAID PR.

    Callers that need this for batch aggregation MUST have eager-loaded
    `entry.payment_requisition` (otherwise the access triggers a lazy
    load — illegal in async contexts). For SQL aggregations always use
    `entry_spend_amount_expr()` instead.
    """
    if getattr(entry, "is_advance_breakdown", False):
        return Decimal(0)
    pr = getattr(entry, "payment_requisition", None)
    if pr is None or getattr(pr, "status", None) != PRStatus.PAID:
        return Decimal(0)
    return (
        (entry.amount_to_be_paid or Decimal(0))
        + (entry.gst_amount or Decimal(0))
        - (entry.tds_amount or Decimal(0))
    )
