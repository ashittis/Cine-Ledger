"""Single source of truth for "how much did this entry spend".

The invariant this module enforces (read twice):

    The movie budget is reduced by the BASE AMOUNT ACTUALLY RELEASED to a
    vendor (`Entry.released_amount`) — never the GST or TDS legs. The
    Accounts Team releases an approved PR's vendor lines in installments;
    each release increments `released_amount`. Drafts, in-flight PRs,
    non-PR / unreleased entries and reconciliation breakdowns spend 0.

This makes spend BASE-ONLY (GST/TDS are tax pass-through, not budget) and
PARTIAL-AWARE (a half-released line spends half) at every aggregation site
at once — they all route through this module, so the answer is identical
everywhere.

For float / cash-in-hand figures, use `cash_math.cash_spent_amount_expr()`
instead — different plane, different invariants.
"""
from decimal import Decimal
from sqlalchemy import ColumnElement, case, func
from app.models.entry import Entry


def entry_spend_amount_expr() -> ColumnElement[Decimal]:
    """BUDGET-PLANE spend = base amount released so far. Use inside func.sum()
    for every aggregation that produces a budget / total_spent / burn /
    department figure.

      - rows flagged `is_advance_breakdown` return 0 (reconciliation overlay;
        the advance row itself already carries the released amount)
      - every other row returns `released_amount` (0 until the Accounts Team
        releases it; the released amount excludes GST/TDS)

    Plane A only — never add fund_releases.amount to this. This is NOT the
    cheque/net-payable figure (that adds GST and subtracts TDS) — for the PR
    total use the explicit net expression, not this one."""
    return case(
        (Entry.is_advance_breakdown.is_(True), Decimal(0)),
        else_=func.coalesce(Entry.released_amount, Decimal(0)),
    )


def entry_paid_base_amount_expr() -> ColumnElement[Decimal]:
    """Base amount released — identical to `entry_spend_amount_expr()`.

    Kept as a named alias for the New-PR "Advanced / Paid Till Date" auto-fill,
    which wants principal-paid-to-date without the tax legs. Now that spend is
    base-only everywhere, the two coincide."""
    return entry_spend_amount_expr()


def entry_spend_amount(entry: Entry) -> Decimal:
    """Python equivalent of entry_spend_amount_expr() for in-memory rows.
    Returns the base amount released so far (0 for advance-breakdown rows)."""
    if getattr(entry, "is_advance_breakdown", False):
        return Decimal(0)
    return entry.released_amount or Decimal(0)
