"""Cash-plane spend helper — CASH payment-mode entries only.

Companion to `entry_math` (which is budget-plane, all modes). The split:

  • Budget plane (entry_math): every non-deleted entry counts. A bank
    transfer reduces the movie's budget because HO actually paid the vendor.

  • Cash plane (this module): only CASH-mode entries count. Bank transfers /
    cheque / UPI are wired from HO's bank — they never came out of the
    cashier's pocket, so they must not drain the cashier's float.

Both planes use the same per-entry rupee figure (`net_payable` =
amount_to_be_paid + gst_amount − tds_amount) — TDS is withheld, not handed
over. Only the payment-mode FILTER differs.
"""
from decimal import Decimal
from sqlalchemy import ColumnElement, case
from app.models.entry import Entry, PaymentMode


def cash_spent_amount_expr() -> ColumnElement[Decimal]:
    """CASH-only SQL expression: net_payable when payment_mode = CASH AND
    the entry is NOT a PR line item, else 0.

    Use inside func.sum() for cashier float / cash-in-hand aggregations.
    NEVER use for budget figures — see app.services.entry_math instead.

    v4 follow-up (separating PR-paid spend from float):
      - rows flagged `is_advance_breakdown` return 0 (reconciliation overlay)
      - rows with a `payment_req_id` return 0 — PR line items are paid by
        HO directly from the movie budget, they never come out of the
        Accountant's float. Only standalone Cash Ledger spends drain float.
      - rows flagged `extra.ho_cash` return 0 — H/O Cash Ledger notes track
        head-office spending of a PAID H/O PR; they never drain any
        project cashier's float.
    """
    return case(
        (Entry.is_advance_breakdown.is_(True), Decimal(0)),
        (Entry.payment_req_id.isnot(None), Decimal(0)),
        (Entry.extra["ho_cash"].as_boolean().is_(True), Decimal(0)),
        (
            Entry.payment_mode == PaymentMode.CASH,
            Entry.amount_to_be_paid + Entry.gst_amount - Entry.tds_amount,
        ),
        else_=Decimal(0),
    )


def cash_spent_amount(entry: Entry) -> Decimal:
    """Python equivalent for in-memory rows. Returns 0 for non-CASH entries,
    breakdown rows, PR line items (HO paid those, not the Accountant), and
    H/O Cash Ledger notes (extra.ho_cash — head-office tracking only)."""
    if getattr(entry, "is_advance_breakdown", False):
        return Decimal(0)
    if getattr(entry, "payment_req_id", None) is not None:
        return Decimal(0)
    if (getattr(entry, "extra", None) or {}).get("ho_cash"):
        return Decimal(0)
    if entry.payment_mode != PaymentMode.CASH:
        return Decimal(0)
    return (
        (entry.amount_to_be_paid or Decimal(0))
        + (entry.gst_amount or Decimal(0))
        - (entry.tds_amount or Decimal(0))
    )
