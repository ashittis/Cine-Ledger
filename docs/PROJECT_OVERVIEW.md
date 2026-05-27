# Cine-Ledger — Platform Overview

> A portable, self-contained description of the project's flow and core, intended for
> sharing with other AI/dev platforms to solicit architecture, product, and security
> feedback. Pair this with [WORKFLOW_AND_UX.md](./WORKFLOW_AND_UX.md) (role-by-role
> walkthroughs and UI conventions).

## 1. What it is
Cine-Ledger is a **production-finance operating system for film production houses**. It
replaces the traditional manual / Excel-based payment-requisition and accounts
workflow with an end-to-end digital system of record, layered over a structured
**movie budget** (Head of Expense → Sub-Head → Particular). Every entry is a real
financial transaction (vendor payments, advances, GST/TDS), drawn down against a
budget line, so **data integrity, auditability, and budget reconciliation are
non-negotiable**.

## 2. Users & roles
- **Admin** — invites users, assigns roles & projects, manages projects.
- **Producer** — global stakeholder; dashboards across all projects.
- **Executive Producer (EP)** — project-scoped stakeholder; receives notifications
  and views expense sheets / daily sheets / inventory for assigned projects.
- **Cashier** — on-ground data entry: maintains the movie budget draft, creates /
  edits / submits expense entries (Form or Spreadsheet), uploads Bill Copy and
  Aadhar/GST Copy.
- **Accountant** — reviews submitted entries: edit a correction, approve, flag
  (with reason), release payment.

Access rule: Admin / Producer / Accountant are **global**; Cashier / EP are
restricted to projects they're explicitly assigned to (`ProjectAssignment`).
Trying to reach an unassigned project returns 403 and bounces to the project picker.

## 3. End-to-end flow (core lifecycle)

```
Cashier logs entry  ──►  PENDING ──submit──►  UNDER_REVIEW
                                                  │
                         Accountant reviews ──────┤
                                                  ├─ approve ─►  APPROVED ──release──► PAYMENT_RELEASED
                                                  └─ flag ────►  FLAGGED ──(cashier fixes & resubmits)──► UNDER_REVIEW
```

- Each entry belongs to a **project** + **date**, carries a sequential
  `entry_number` unique per project, and is linked to a **budget line**
  (Head + Sub-Head + Particular).
- Every state change / edit / delete writes an **immutable audit log** row and
  triggers in-app notifications to the relevant roles.
- Status transitions are **row-locked** server-side (no double-approve,
  approve-after-flag, double-release).
- A **daily Excel "payment requisition" sheet** per project/date is
  auto-regenerated on any change, matching the production house's exact paper
  format (company / movie header, SR no, party, expense head, budget, bill,
  advance, balance, amount, GST, TDS, net payable, banking, PAN / GST, doc links,
  totals row, role-based approval footer). Downloadable as `.xlsx`.

## 4. Budget module (Head → Sub-Head → Particular)

A fixed taxonomy structures every entry:

```
Heads (5)                   Sub-Heads (curated per head)        Particulars (free text)
─────────────────           ──────────────────────────         ────────────────────────
PRE PRODUCTION              WRITERS / DIRECTION / …            Director  / Asst Director
ARTISTE DEPARTMENT          HERO / HEROINE / OTHER             "Anu Vardhan", …
TECHNICIAN DEPARTMENT       DIRECTION / ART / DOP / …          DOP name, art director, …
SHOOTING EXPENSES           50+ specific sub-heads             vendor / crew / hire vendor
POST PRODUCTION             EDITING / DUBBING / VFX / …        studio, label, …
```

For each movie the cashier / accountant fills a **Total Movie Budget** draft of
`(Head, Sub-Head, Particular) → budgeted_amount` plus party / PAN / GST / bank
fields. These rows are **BudgetLine** records.

Each daily entry **links to a BudgetLine** and draws from it:

- `paid_amount(line)  = Σ entry.amount_to_be_paid where status = PAYMENT_RELEASED`
- `balance(line)      = line.budgeted_amount − paid_amount(line)`

Balance is always **derived from current entries** — releasing or
soft-deleting an entry instantly recomputes Paid / Balance everywhere (budget
page, drill-down cards, particular dropdowns in the entry form). Roll-ups bubble
up to Sub-Head, Head, and project totals.

## 5. Financial logic (must stay exact)
- `balance_amt_payable = total_bill_amount − advance_paid`
- GST and TDS are entered as **percentage rates** (GST 5 / 12 / 18 / 28 %, TDS
  1 / 2 / 5 / 10 %, or None) and the rupee amounts auto-compute off *Amount to
  be Paid Now*.
- `net_payable = amount_to_be_paid + gst_amount − tds_amount`
- All money is `Decimal(18,2)` end-to-end; aggregates summed in `Decimal` (no
  float drift); totals always reconcile DB ↔ API ↔ Excel ↔ Budget rollup.
- Indian compliance fields captured per vendor: PAN, GSTIN, bank account /
  IFSC, Bill Copy + Aadhar / GST Copy attachments.

## 6. UX shape

**Cashier / Accountant** sign in → **project picker** (big movie cards, only the
movies they're allowed to see) → click into one → **in-project workspace** with a
project-scoped sidebar:

```
← All Projects
Budget Breakdown      (drill-down: Head cards → Sub-Head cards → Excel leaf)
Expense Sheet         (form + custom spreadsheet toggle for daily entries)
Total Movie Budget    (editable spreadsheet of budget lines)
Daily Sheets          (generated .xlsx history per date)
Inventory             (approved/released spend grouped by department)
```

Everything inside is scoped to that movie. The Expense Sheet has a
**Form ⟷ Spreadsheet** toggle:

- **Form** — guided modal: Head → Sub-Head → Particular cascade, picking a
  particular auto-fills party/PAN/GST/bank from the budget line and shows a live
  "balance after this entry" strip; supports Bill Copy + Aadhar/GST Copy upload.
- **Spreadsheet** — a **custom lightweight editable table** (native `<input>` /
  `<select>` driven, sticky header, computed GST / TDS / Net columns) for bulk
  entry. No AG Grid or third-party data grid is used.

Accountant review actions (Edit / Flag / Approve / Release) live inline on the
Expense Sheet rows and on the entry-detail page.

## 7. Architecture
**Frontend** — Next.js 16 (App Router, all client components), TypeScript,
Tailwind v4, react-hook-form, shadcn/ui (Radix primitives), lucide-react. JWT in
`localStorage` (24 h). In-memory 30 s GET cache keyed by full path + query; cache
busted on mutations. Role-gated routes via a `ProtectedRoute` wrapper.
Spreadsheets use a custom `EditableSheet` component (no AG Grid / no data-grid
library).

**Backend** — FastAPI (async), SQLAlchemy 2 async ORM, PostgreSQL (asyncpg),
Alembic migrations. APScheduler for scheduled email digests. Pydantic v2 schemas
with validators (amounts ≥ 0, total bill > 0, rates 0 – 100, non-blank
vendor/category, valid Head/Sub-Head pair).

**Storage** — Document attachments in AWS S3 (presigned URLs); generated sheets
stored locally and optionally mirrored to S3. Email via SMTP for invites /
notifications.

**Data model (core tables)**
- `projects` (company / movie / requisition metadata, budget total).
- `users` + `project_assignments` (M:N), role, soft-delete.
- `budget_lines` — `(project_id, head_of_expense, sub_head_of_expense,
  particular_name)` UNIQUE; budgeted_amount, vendor/PAN/GST/bank draft fields,
  soft-delete.
- `entries` — the financial record: linked to a `budget_line` (FK SET NULL),
  carries head/sub/particular for fast filtering, amounts, GST / TDS rate + amount,
  banking, status, timestamps, soft-delete. `UNIQUE(project_id, entry_number)`.
- `documents` — S3-backed, typed (`bill_copy` / `aadhar_gst_copy` / `other`),
  FK to entry as SET NULL.
- `audit_logs` — append-only, FK to entry as SET NULL so history outlives the
  entry it describes.
- `notifications`.

**Repo layout** — `backend/app/{models,routers,services,schemas,dependencies,
constants}`, `backend/alembic/versions/`; `frontend/src/app/{pages,components,
lib,context}` plus role-based App Router segments
(`{cashier,accountant,producer,ep,admin}`).

## 8. Integrity & safety design (already hardened)
- **No hard deletes** of financial data: entries / users / budget lines are
  **soft-deleted** (`deleted_at`); all reads filter it out; audit history is
  immutable (`ON DELETE SET NULL`, never cascaded away).
- **Concurrency-safe entry numbering**: DB unique constraint
  `UNIQUE(project_id, entry_number)` + retry-with-jittered-backoff; status
  transitions take a row lock and re-check state (no double-approve /
  approve-after-flag).
- **Authorization**: project-access enforced on entry, document, and budget-line
  read / write / delete (no cross-project data leakage / IDOR).
- **DB hardening**: query-driven composite indexes, CHECK constraints
  (non-negative money, rate 0 – 100, total_bill_amount > 0),
  `Numeric(18,2)` (handles > ₹100 cr), tuned connection pool + statement
  timeout, Alembic with `compare_type` / `compare_server_default`.
- **Validation**: Pydantic rejects negative amounts, zero/blank bill, rate > 100,
  blank vendor/category; `page ≥ 1`; `limit` clamped server-side.

## 9. Current state & roadmap (candid)

**Working & verified:**
- Full cashier ⇄ accountant lifecycle (submit / approve / flag / release /
  resubmit / edit-correction).
- Budget module: Head / Sub-Head / Particular taxonomy; Total Movie Budget
  spreadsheet (add / edit / delete with dirty-tracked save); live Paid / Balance
  rollups (per particular, per Sub-Head, per Head, per project).
- Project-picker → workspace UX for cashier & accountant; project-scoped sidebar.
- **Hierarchical drill-down landing** (Head cards → Sub-Head cards → Excel leaf
  view of particulars + entries) as the in-project landing.
- Two entry modes on the Expense Sheet: **Form** (with cascade + autofill + live
  balance + two-channel document upload) and **Spreadsheet** (custom
  `EditableSheet`, native inputs/selects, computed columns).
- GST / TDS auto-calc, Decimal-correct totals, Excel export matching the
  production format.
- Soft-delete + immutable audit, concurrency-safe numbering (tested 20-way),
  project-scoped authorization, schema hardening migrations (up/down tested).
- AG Grid was tried and **removed entirely** in favour of the custom
  `EditableSheet` — eliminated a class of ResizeObserver / first-click-select /
  popup-commit bugs.

**Known-open / good areas for external suggestions:**
- **Scale / ops:** no table partitioning or archival for `entries` / `audit_logs`
  / `notifications` (matters at multi-million rows over years); no automated
  backup / point-in-time-recovery strategy yet.
- **Frontend at scale:** list / sheet views fetch with fixed limits (200 – 500)
  and no virtualization / server-pagination UI — fine now, will lag on very
  large days; the custom spreadsheet doesn't virtualize either.
- **Auth / session:** JWT in localStorage, hard redirect on 401 can lose unsaved
  form work; no refresh-token rotation; role checks enforced server-side but
  client also guards.
- **Misc:** `datetime.utcnow()` deprecated usage project-wide (cosmetic); a true
  Alembic baseline migration should be authored before relying solely on
  migrations in prod (fresh DBs still bootstrap via `create_all` then `stamp
  head`); no rate limiting on auth; invite token not cleared after acceptance.
- **Budget UX:** documents can't be attached via the Spreadsheet path (use the
  Form). Existing budget lines can't have their Head/Sub-Head/Particular
  re-keyed; you must delete + re-add.
- **Compliance depth:** GST / TDS captured but no statutory return generation,
  TDS-section mapping, or reconciliation / ledger export beyond the daily sheet.
- **Approvals:** single-accountant approval today; the paper form has a multi-
  step Prepared / Authorised / 1st / 2nd / Final approver chain that isn't
  modelled yet.

## 10. Good questions to ask a reviewer
- Is soft-delete + append-only audit sufficient for Indian financial-record
  retention, or is a separate immutable ledger / signed-export required?
- Partitioning vs archival strategy for unbounded `entries` / `audit_logs`?
- Should approvals be a configurable multi-level workflow (Prepared / Authorised
  / 1st / 2nd / Final) rather than single accountant?
- Auth hardening: move JWT to httpOnly cookie + refresh rotation?
- What GST / TDS statutory outputs (GSTR, 26Q, Form 16A) would make this
  audit-ready?
- For the Spreadsheet entry path, should we add Excel paste / column-aware
  keyboard navigation, or keep it intentionally lightweight?
