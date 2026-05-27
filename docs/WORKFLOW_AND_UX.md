# Cine-Ledger — Workflow & UX

> A guided tour of how each role uses the platform end-to-end, what they see at
> every step, and the UX conventions used throughout. Pair this with
> [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md) (architecture & data model).

---

## 1. Roles at a glance

| Role | What they do | Landing route |
|---|---|---|
| **Cashier** | Logs daily expense entries on assigned movies; can edit/delete their own pending entries; manages the budget draft. | `/cashier` (project picker) |
| **Accountant** | Reviews submitted entries — approve, flag (with reason), edit a correction, release payment. | `/accountant` (project picker) |
| **Executive Producer (EP)** | Project-scoped stakeholder; gets notifications, views expense sheets/assets. | `/ep` |
| **Producer** | Global oversight; sees all projects, dashboards, daily spend, drill-downs. | `/producer` |
| **Admin** | Manages users (invite, role, project assignments), creates projects. | `/admin` |

**Access rule:** Admin / Producer / Accountant are **global** (see all projects).
Cashier / EP are **project-scoped** via explicit `ProjectAssignment` rows; trying
to deep-link to a non-assigned project returns 403 and bounces them back to the
picker.

---

## 2. Sign-in

```
/login
  → POST /auth/login {email, password}
  → JWT stored in localStorage (cine_ledger_token, 24 h)
  → redirect → ROLE_HOME[user.role]
```

Users are created by an admin via "Invite" — they receive an email link, set a
password, then sign in normally. JWT auto-clears on 401 and bounces to `/login`.

---

## 3. The cashier journey (end-to-end)

```
LOGIN  →  /cashier  (big movie cards — only assigned movies)
            │
            ▼ click a movie card
        /cashier/projects/{id}  =  BUDGET BREAKDOWN  (default landing)
            │
            ├─ Sidebar (project-scoped):
            │     ← All Projects
            │     Budget Breakdown    (you are here)
            │     Expense Sheet       ─►  /expenses
            │     Total Movie Budget  ─►  /budget
            │     Daily Sheets        ─►  /assets
            │     Inventory           ─►  /inventory
            │
            └─ Workspace header (sticky) shows:
                  movie name · code · entries · spent · budget
```

### 3.1 Project picker (`/cashier`)
- Big cards per movie: title, code, **₹Total spent** (large), budget progress bar,
  entry count.
- Click a card → in-project workspace at `/cashier/projects/{id}`.
- Empty state: "No projects assigned to you yet."

### 3.2 Budget Breakdown (in-project landing)
Hierarchical drill-down driven by `/budget-summary`:

```
Level 1 — Head cards (5)
   PRE PRODUCTION · ARTISTE DEPT · TECHNICIAN DEPT · SHOOTING · POST PRODUCTION
   each shows  budgeted / paid / balance
            │ click
            ▼
Level 2 — Sub-Head cards (curated per head)
   e.g. inside ARTISTE DEPARTMENT:  HERO · HEROINE · OTHER ARTISTE
   each shows  budgeted / paid / balance · particular count
            │ click
            ▼
Level 3 — Excel-view leaf
   • Particulars table (budgeted / paid / balance / entry count)
   • Entries table (full ExpenseSheetTable, click a row → entry detail)
```

Breadcrumb at the top: **Budget Breakdown › Head › Sub-Head** (back-clickable).
Empty state nudges the user to add lines on **Total Movie Budget** first.

### 3.3 Total Movie Budget (`…/budget`)
A **custom editable spreadsheet** (sticky header, native `<select>`/`<input>`):

Columns: Head of Expense · Sub Head · Particular · **Budgeted / Contract** · Paid
(read-only, computed) · Balance (read-only, computed) · Vendor · PAN · GST No. ·
Beneficiary · Account No. · IFSC · Description · 🗑 delete.

- New rows are fully editable. Once saved, **Head / Sub-Head / Particular lock**
  (greyed, read-only) — they're the unique key; to re-key, delete and add anew.
- Totals bar (top right): **Budgeted · Paid · Balance** (recompute live).
- **Add rows** appends blanks; **Save all** does dirty-tracked save:
  - new rows → `POST /budget-lines/bulk`
  - changed existing rows → per-row `PATCH /budget-lines/{id}` of editable fields
  - toast summary: `X added · Y updated · Z failed`; reloads to refresh Paid/Balance.
- Delete on a saved row asks for confirmation (soft-delete + audit log); unsaved
  blank rows just disappear locally.

### 3.4 Logging an expense — two ways

The **Expense Sheet** tab (`…/expenses`) has a `Form ◀▶ Spreadsheet` toggle:

#### A. Form ("Log Entry" button)
A wide dialog with sections:
- **Classification:** Head of Expense → Sub Head (dependent dropdown) → Particular
  (dropdown of *existing* budget lines for that head+sub). Picking a particular
  auto-fills the vendor / PAN / GST / bank details from the budget line and shows
  a live **"Balance after this entry"** strip (red if it would go negative).
- **Party & Compliance:** Vendor name, PAN, GST registration, Payment Mode
  (radio: Cash / Bank Transfer / Cheque / UPI).
- **Financial:** Budget Allocated, Total Bill Received, Advanced Paid Till Date,
  Amount to be Paid Now, **GST % / TDS %** as dropdowns (auto-compute the rupee
  amounts), Balance & Net Payable shown auto-computed read-only.
- **Banking:** Beneficiary / Account No. / IFSC.
- **Documents:** two independent uploaders — **Bill Copy** and **Aadhar/GST Copy**
  (PDF/image, up to 10 MB each).
- Footer: **Cancel** · **Save Draft** (status PENDING) · **Save & Submit**
  (status UNDER_REVIEW; accountants get a notification).

#### B. Spreadsheet (Excel-style bulk entry)
Toggle to **Spreadsheet** → an editable grid with the same columns, dependent
dropdowns, and live computed GST Amt / TDS Amt / Net Payable. Fill many rows at
once and **Save all**:
- Validates each row has Head + Sub + Particular + Vendor + Description + Total
  Bill > 0.
- Failed rows are **kept** in the grid; successful rows are cleared and the
  underlying Expense Sheet refreshes.

> The spreadsheet path doesn't attach documents — use the Form if you need to
> upload a bill copy with the entry.

### 3.5 Daily timeline + entries table
In Form mode the Expense Sheet shows a left-side **date timeline** (recent
entry-dates with totals; pick one) and a grouped-by-date entries table. Each row
shows status pill, amounts, account no., mode. The cashier sees **Edit / Delete**
on their own entries when status is `PENDING` or `FLAGGED`.

### 3.6 Daily Sheets (`…/assets`)
A list of auto-generated `.xlsx` daily payment-requisition sheets — view in-app,
download, or trigger a manual **Refresh** (regenerate). The sheet is the exact
production-house format (Company Name, Movie Name, Payment Requisition No, Date,
SR no, Party Name, Head of Expenses, Description, Budget, Bill, Advance, Balance,
Amount, GST, TDS, Net Payable, Banking, PAN, GST, Bill Copy / Aadhar-GST Copy
links, totals row, roles-only approval footer).

### 3.7 Inventory (`…/inventory`)
Departments tab strip → table of approved/released line items with `Net Payable`,
per-department total + grand total. Read-only.

---

## 4. The accountant journey

```
LOGIN  →  /accountant  (movie cards — all projects)
            │ click a movie card
            ▼
        /accountant/projects/{id}  =  BUDGET BREAKDOWN
            │
            ├─ Sidebar same as cashier (project-scoped)
            ▼
        …/expenses  →  Expense Sheet (review actions per row)
```

On the Expense Sheet, each row shows inline actions based on status:

| Status | Available actions |
|---|---|
| `UNDER_REVIEW` | **Edit** · **Flag** (reason required) · **Approve** |
| `FLAGGED` | **Edit** (corrections allowed) |
| `APPROVED` | **Release Payment** |
| `PAYMENT_RELEASED` | — (terminal) |

- **Edit** opens the same form drawer in "correction" mode (Save Changes only —
  no Save & Submit, since the entry is already in the pipeline).
- **Flag** opens a dialog requiring a note; the cashier gets a notification with
  the reason and can fix and resubmit.
- **Approve** moves it to `APPROVED`; the daily Excel sheet regenerates in the
  background; EP + Producer get notified.
- **Release Payment** sets `released_at` and notifies the cashier and EP.

Clicking the body of a row opens the **Entry Detail** page
(`/accountant/entries/{id}`) for a full read-only view with documents, audit log
and status timeline; same actions are available there.

---

## 5. Entry lifecycle (state machine)

```
            CASHIER                                ACCOUNTANT
   ┌───────────────────────┐               ┌──────────────────────────┐
   │                       │               │                          │
   │  log + Save Draft     │               │                          │
   │     ▼                 │               │                          │
   │  PENDING              │── submit ───►│  UNDER_REVIEW             │
   │    ▲                  │               │     │   │                │
   │    │ resubmit         │               │     │   │ approve        │
   │    │ (after fix)      │               │  flag│   ▼                │
   │  FLAGGED ◄──flag──────┤───────────────│     │  APPROVED          │
   │                       │               │     │     │              │
   │                       │               │     │     │ release      │
   │                       │               │     │     ▼              │
   │                       │               │     │  PAYMENT_RELEASED  │
   └───────────────────────┘               └──────────────────────────┘
```

- Every transition writes an immutable `AuditLog` row and triggers in-app
  notifications.
- Cashier can **edit** only their own entries in `PENDING` / `FLAGGED`.
- Accountant can edit any entry in `UNDER_REVIEW` / `FLAGGED` (correction flow).
- **Delete is soft** — entries (and users) are never physically removed; their
  audit history survives.
- Status transitions are **row-locked** (DB-level) — no double-approve, no
  approve-after-flag race.

---

## 6. Financial logic, visible everywhere

- `balance_amt_payable = total_bill_amount − advance_paid`
- `gst_amount  = amount_to_be_paid × gst_rate / 100`  (auto)
- `tds_amount  = amount_to_be_paid × tds_rate / 100`  (auto)
- **`net_payable = amount_to_be_paid + gst_amount − tds_amount`**
- **Budget balance** (per particular):
  `balance = budgeted_amount − Σ amount_to_be_paid where entry.status = PAYMENT_RELEASED`

All money is `Decimal(18,2)` end-to-end. Totals and rollups are summed in
`Decimal` server-side; the UI formats with `Intl.NumberFormat("en-IN", { style:
"currency", currency: "INR" })`. Budget rolls up live: releasing one entry
updates the particular's Paid/Balance, the Sub-Head card, the Head card, and the
project totals on the picker.

---

## 7. UX conventions

### Project workspace shell
Every in-project page shares the same chrome:
1. **Sidebar (left)** — sticky, switches to project-scoped items when inside a
   project: `← All Projects · Budget Breakdown · Expense Sheet · Total Movie
   Budget · Daily Sheets · Inventory`.
2. **Workspace header (top)** — back link, movie title + code + production house,
   plus live counters: **Entries · Spent · Budget** (and a per-page action like
   "Log Entry" or "Save all").
3. **Sub-bar / breadcrumb** — page title + filters / inline totals where useful.
4. **Body** — page content (table / grid / drill cards).

### Spreadsheet UX (custom `EditableSheet`)
Used by Total Movie Budget and Expense-Sheet → Spreadsheet:
- Native `<input>` / `<select>` cells — single-click selection.
- ▾ chevron on dropdown cells; placeholder text in empty cells.
- Locked (read-only, greyed) cells when a row is saved (e.g. Head/Sub/Particular).
- Computed cells shaded (`bg-gray-50`) and right-aligned mono.
- **Tab** moves between cells natively (browser); **Enter** doesn't add a row —
  use the **Add rows** button (predictable).
- Sticky table header; horizontal scroll for wide column sets.
- Hover row highlight (`bg-blue-50/30`).

### Toasts & confirmations (sonner)
- Saves: `success` toast on each major mutation; `warning` if a side-effect
  failed (e.g. entry saved but document upload failed).
- Destructive actions (Delete entry / Delete budget line) require an
  `AlertDialog` confirm.
- Failed bulk saves report a count and keep failed rows in the grid.

### Loading & empty states
- Tables: "Loading…" placeholder while fetching; explicit empty states with a
  CTA where it makes sense (e.g. "Add the first line").
- Project workspace: graceful redirect to the picker on 403/404.

### Status colours
| Status | Pill colour |
|---|---|
| PENDING | amber |
| UNDER_REVIEW | blue |
| APPROVED | green |
| FLAGGED | red |
| PAYMENT_RELEASED | dark green |

The Excel export reuses the same palette for the row backgrounds.

---

## 8. Other surfaces

- **Notifications bell (top-right)** — unread count badge; opens a list, mark as
  read individually or all. Driven by `/notifications` endpoints; created on
  submit / approve / flag / release / invite.
- **Producer Dashboard** (`/producer`) — KPI cards (Pending Review, Flagged,
  Released Today, etc.), project list with totals, daily spend chart, drill-down
  to a specific date (`/producer/daily/[date]`) and project
  (`/producer/projects/[id]`).
- **EP Expense Sheet** (`/ep`) — read-only entries across the EP's assigned
  projects plus the global Daily Sheets library.
- **Admin Console** (`/admin`) — users (invite, role, project assignments, soft
  delete), projects (create/edit), and basic system info.

---

## 9. Keyboard & accessibility

- `Tab` / `Shift-Tab` navigates form fields and spreadsheet cells (native).
- `Esc` closes dialogs.
- Sidebar `Sign out` and `Change password` are always reachable from the
  bottom-left avatar block.
- Native `<select>` is used for dropdowns — supports type-ahead and arrow keys.

---

## 10. Quick reference — typical day flows

**Cashier daily flow**
1. Sign in → pick today's movie card.
2. Optionally update **Total Movie Budget** (add a new particular, raise an
   amount).
3. Switch to **Expense Sheet** → today's date → **Log Entry** (form) for a
   single bill *or* **Spreadsheet** for many at once → fill rows → **Save all** →
   **Save & Submit**.
4. If anything comes back flagged: open it from the Expense Sheet → fix → submit.

**Accountant daily flow**
1. Sign in → pick a movie card.
2. **Expense Sheet** → triage `UNDER_REVIEW` rows: Edit if needed → Approve, or
   Flag with a reason.
3. **Release Payment** on approved rows once funds are actually disbursed.
4. Spot-check **Budget Breakdown** to confirm particulars stay within budget.

**Producer / EP daily flow**
1. Dashboard → check pending counts and today's release total.
2. Drill into a project that's near budget cap; review the day's entries; export
   the daily sheet if needed.
