# Cine-Ledger

A web app for running a film production's daily finances — pre-allocated budgets, expense logging, approvals, payment release, audit trail. Replaces the WhatsApp'd Excel files most productions still rely on.

**Stack:** Next.js 16 + React + TS + Tailwind v4 · FastAPI + Postgres + SQLAlchemy · S3 for docs · JWT auth.

## Roles

| Role | Scope | Does |
|---|---|---|
| Admin | global | creates projects, invites users, assigns roles |
| Producer | global | dashboards, drill-downs, daily spend |
| Accountant | global | approve · flag · edit · release payment |
| Cashier | assigned projects | logs expenses, manages budget draft |
| EP | assigned projects | read-only stakeholder |

## Data model

```
Project
 ├─ BudgetLine   head → sub-head → particular, with budgeted ₹
 ├─ Entry        logged expense (FK → BudgetLine)
 ├─ Document     bill / Aadhar-GST in S3
 ├─ AuditLog     immutable change trail
 └─ DailySheet   auto-generated .xlsx payment requisitions
```

Taxonomy: **3 phases → 5 heads → many sub-heads**. Phases = Pre Production · Running Process · Post Production. Custom heads/sub-heads can be added inline per project.

## End-to-end flow

1. **Admin** creates project, assigns users.
2. **Producer/Cashier** pre-fills every line of the movie's budget in one flat Excel: `Head · Sub-Head · Particular · Vendor · Budgeted · PAN · GST · Bank · Notes`. Head & Sub-Head are dropdowns (with + Add new); Particular is free text.
3. **Cashier** logs daily bills (form or bulk Excel). Picking Head→Sub→Particular auto-fills vendor/PAN/GST/bank from the matching budget line. Save Draft = `PENDING` · Save & Submit = `UNDER_REVIEW`.
4. **Accountant** reviews each entry: **Approve** · **Flag** (with reason) · **Edit** · **Release Payment**.
5. Each release decrements the particular's balance → bubbles up to sub-head, head, phase, project totals in real time.

## Entry lifecycle

```
PENDING ──submit──► UNDER_REVIEW ──approve──► APPROVED ──release──► PAYMENT_RELEASED
   ▲                      │
   └────fix & resubmit─ FLAGGED
```

Every transition writes an `AuditLog` row + sends an in-app notification. Status changes are DB row-locked. All deletes are soft.

## Financial logic

All money `Decimal(18,2)`, displayed as `en-IN` INR.

- `net_payable = amount_to_be_paid + gst − tds`
- `balance = budgeted_amount − Σ amount_to_be_paid` of linked entries
- Roll-ups (particular → sub-head → head → phase → project) computed server-side via SQL `GROUP BY`.

## Main pages

| Page | URL | Role | Function |
|---|---|---|---|
| Total Movie Budget | `/[role]/projects/[id]/budget` | Cashier/Producer | flat editable Excel — pre-allocate every line |
| Budget Breakdown | `/[role]/projects/[id]/breakdown` | Cashier/Accountant | drill: phase → head → leaf Excel grouped by sub-head |
| Expense Sheet | `/[role]/projects/[id]/expenses` | Cashier/Accountant | log bills (form or bulk Excel) · review · release |
| Daily Sheets | `/[role]/projects/[id]/assets` | all | auto-generated .xlsx payment requisitions |
| Inventory | `/[role]/projects/[id]/inventory` | all assigned | released entries by department |
| Producer Dashboard | `/producer` | Producer | KPIs, daily spend chart, drill-downs |
| Admin Console | `/admin` | Admin | users, projects |

## UX

- Custom **EditableSheet** powers every grid: column resize/reorder · per-row height drag · zoom toolbar + Ctrl ± + Ctrl-scroll · formula bar · Excel-style row/col headers. Layout persists per-surface in `localStorage`.
- Toasts (sonner) on every mutation; `AlertDialog` confirms on destructive actions.
- Status pills: amber PENDING · blue UNDER_REVIEW · green APPROVED · red FLAGGED · dark green PAYMENT_RELEASED (reused in Excel exports).
- Notifications bell with unread badge. SSE streams keep concurrent editors in sync.

## Why

A production needs a live answer to "where is the money right now, how much is left in HERO's budget?" — with a paper trail strong enough for an audit. Cine-Ledger gives every role exactly that.
