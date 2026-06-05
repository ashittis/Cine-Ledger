# Claude Code Task (v4) — Payment Requisition Redesign: Approval Chain + Role Re-Addressing + Advance-via-PR

> **Paste into Claude Code in VS Code (Cine-Ledger repo open).**
> This is a **high-level plan** for a large, multi-part change. Execute **phase by phase**, smallest reviewable diffs, and **pause for review after each phase.** Several phases have **CONFIRM-BEFORE-BUILD decision gates** — do not implement past a gate until I answer. Start with Phase 0 (Recon).
> Prior work that is already live and must not be silently broken: the entry lifecycle (§12–13), the Cash Ledger / two-plane model (§21), and the no-double-count principle. One part of this redesign **intentionally revises** the cash-ledger budget rule — see Phase 4, and do not touch it until the gate is answered.

---

## 0. The big picture — three intertwined changes

1. **Re-address the roles** to the production house's real titles, and **add three new roles**. The PR sheet (uploaded) ends in a fixed signature chain: Accountant → Audit → Executive Producer → Account's Team → Finance Controller → CEO → Chairman.
2. **Turn the Payment Requisition from a "stamp" into a first-class object** with a sequential, transparent, multi-role **approval chain**. Every role sees who has approved and who is still pending, up to whom it has reached.
3. **Route the accountant's daily-shoot advance (e.g. ₹1 lakh) through the same PR chain**, and change how that advance hits the budget: **manual, issue-time, attributed to the accountant** — with the spend typed in as a breakdown the Account's Team can verify.

Keep working as-is: the **Head of Expense / Sub-head dropdowns sourced from the total movie budget** stay exactly as they are.

---

## 1. Phase 0 — Recon (do first, report, wait for "go")

Read and confirm the current state of: `models/entry.py` (`EntryStatus`, `PaymentMode`), `models/user.py` (`Role`, `ProjectAssignment`), `models/payment_batch.py`, `routers/entries.py` (the `payment-requisitions/stamp` endpoint + `Project.next_payment_req_no`), `routers/projects.py`, the Cash Ledger router/model (`fund_ledger.py`, `fund_release.py`, `fund_request.py`), `lib/constants.ts` (`Role`, `ROLE_HOME`, `ROLE_LABELS`), `Sidebar.tsx`, and the route folders `/cashier/*`, `/accountant/*`, `/ep/*`, `/producer/*`.

**Report back:** (a) every place the `Role` enum value and the strings `"cashier"` / `"accountant"` appear (backend enum, role guards, route prefixes, sidebar, ROLE_HOME/LABELS, notification recipient logic, capability checks); (b) how PR is currently represented (confirm it's just `payment_req_no` stamped on entries + the project counter, with `payment_batch.py` thin/unused); (c) how the Cash Ledger advance flow (FundRequest → fulfill → FundRelease) works today and how it treats the budget. Then wait for "go".

---

## 2. Phase 1 — Role re-addressing (rename + add) [CONFIRM scope first]

### The mapping
| PR chain slot | Real title (display label) | System role slug | Was (current) | Suggested scope |
|---|---|---|---|---|
| Prepared by | **Accountant** | `accountant` | `cashier` | per-project |
| Authorised by | **Audit** | `audit` *(NEW)* | — | company-wide |
| 1st Verification by | **Executive Producer** | `executive_producer` | `executive_producer` | per-project |
| 2nd Verification by | **Account's Team** | `accounts_team` | `accountant` | per-project |
| 1st Approval by | **Finance Controller** | `finance_controller` *(NEW)* | — | company-wide |
| 2nd Approval by | **CEO** | `ceo` *(NEW)* | — | company-wide |
| Final Approval by | **Producer** (the sheet calls this "Chairman" — keep the label **Producer**) | `producer` | `producer` | company-wide |
| Platform operator | **Admin** | `admin` | `admin` | global |

### ⚠️ Migration hazard — slug collision
The old `accountant` slug must become `accounts_team`, and the old `cashier` slug must become `accountant`. If you migrate naively you will clobber data. **Order matters:** migrate `accountant → accounts_team` FIRST, then `cashier → accountant`. Write a reversible Alembic data migration that maps existing users and `ProjectAssignment`s, plus any role-string references in guards/notifications.

### Decisions to confirm before building Phase 1
- **D1 — Route prefixes:** rename the URL folders (`/cashier → /accountant`, `/accountant → /accounts-team`) for clarity, or keep the internal slugs and only change display labels? (Renaming is cleaner long-term but a bigger diff. Recommend rename.)
- **D2 — Scope of new roles:** are Audit / Finance Controller / CEO / Producer company-wide (approve across all movies), and Accountant / Account's Team / EP per-project? (Recommended defaults in the table.)

### Build
Extend the `Role` enum and `ROLE_LABELS` / `ROLE_HOME`, add admin invite support for the new roles, update `require_roles` guards, the capability matrix, and the sidebar. New roles each need a landing route (even if minimal at first). Display labels everywhere must use the real titles above.

---

## 3. Phase 2 — Payment Requisition becomes a first-class object

Replace the "stamp a number on entries" model with a real PR object that carries its own lifecycle.

### Data model (sketch)
- **`PaymentRequisition`** — `id`, `project_id`, `pr_no` (per-project, keep the monotonic counter), `pr_type` (`VENDOR_PAYMENT` | `ADVANCE`), `prepared_by_id` (the Accountant), `status` (`DRAFT` | `IN_APPROVAL` | `APPROVED` | `PAID` | `RETURNED`), `advance_holder_id` (the Accountant, for ADVANCE type), `title/note`, `total_amount` (derived), `raised_at`, `approved_at`, `paid_at`, `paid_by_id`, `created_at`, `deleted_at`.
- **PR line items** — reuse `Entry` as the line item: add `entry.payment_req_id` FK so a PR composes its entries (they already hold Party/Head/Description/amounts/GST/TDS/Net Payable/beneficiary/PAN/GST/doc flags/remarks — the exact columns in the uploaded sheet). The Head/Sub-head dropdown from the budget stays as-is. For an ADVANCE-type PR, the line item is the advance amount itself.
- **`PRApprovalStep`** — `id`, `pr_id`, `step_order`, `role` (slug), `status` (`PENDING` | `APPROVED` | `RETURNED`), `approver_id` nullable, `decided_at` nullable, `note` nullable.

### The approval pipeline (the one-way chain)
On **raise**, create the ordered steps (the 7 chain slots from §2, in order), all `PENDING`. The PR's **current step** = the lowest `step_order` still `PENDING`. A role can act only when their step is the current one.
- **Approve** → step `APPROVED`, advance to next step. When the last step approves → PR `APPROVED` ("fine and good to go").
- **Return / raise objection** (decision D3 below) → records a reason, sets the PR `RETURNED` to the preparer, preserving the full trail (consistent with the existing flag-don't-reject philosophy — never destroy history).

### Decision to confirm before building Phase 2
- **D3 — Rejection path:** you described a "one-way permission path." Real chains still need a way to send a PR back. Recommend a **Return-with-reason** at any step that bounces the PR to the Accountant to fix and re-raise (not a hard reject). Confirm you want this, or a strictly forward-only chain.
- **D4 — Chain configurability:** hardcode the 7-step chain (matches this house's sheet) or make it a per-project configurable template? Recommend hardcoded now, configurable later.

### Endpoints (sketch)
`POST /projects/{id}/payment-requisitions` (create DRAFT), add/remove line-item entries, `POST .../{pr_id}/raise` (creates steps, status IN_APPROVAL), `POST .../{pr_id}/approve` (current-step role only), `POST .../{pr_id}/return` (reason), `POST .../{pr_id}/mark-paid` (Account's Team, only when APPROVED), `GET .../{pr_id}` (full PR + steps + line items), `GET /projects/{id}/payment-requisitions?status=&awaiting_role=` (queues). Retire the old `/payment-requisitions/stamp` (or keep as the create-from-selection helper).

---

## 4. Phase 3 — Per-role PR interfaces (every role now has one)

Until now only ~3 roles had real screens. Now every chain role needs PR-facing UI.

| Role | Sees | Can do |
|---|---|---|
| **Accountant** (prepared) | own PRs + their status; full chain timeline | Create/prepare/raise PRs; record advance-spend breakdown (Phase 4); re-raise a returned PR |
| **Audit** | PRs awaiting Audit; all PRs read-only otherwise | Authorise (approve) / Return when it's their step |
| **Executive Producer** | PRs awaiting EP (assigned projects) | 1st Verification approve / Return |
| **Account's Team** | PRs awaiting them; all PRs on the project | 2nd Verification approve / Return; **Mark Paid** after final approval |
| **Finance Controller** | PRs awaiting FC (company-wide) | 1st Approval approve / Return |
| **CEO** | PRs awaiting CEO | 2nd Approval approve / Return |
| **Producer** (Chairman slot) | PRs awaiting final approval + existing dashboards | Final Approval approve / Return |

**Transparency (core requirement):** every PR detail view shows the full approval timeline — each step's role, status (approved / pending / returned), who acted, and when — plus a clear "Currently with: {role}" banner. Anyone with project access can see how far a PR has progressed and who is holding it up. Build this as a shared `PRApprovalTimeline` component reused across all role views. Each role also gets a **"PRs awaiting my approval"** inbox with a count badge.

---

## 5. Phase 4 — Daily advance via PR + the budget model [CRITICAL — CONFIRM BEFORE BUILDING]

### The flow
The Accountant of a movie needs a daily-shoot advance (e.g. ₹1 lakh). They raise an **ADVANCE-type PR** that runs through the **same approval chain**. Once fully `APPROVED`, the **Account's Team records the release** (the actual bank transfer happens outside the app — the app only records it).

### The budget rule (recommended interpretation — confirm)
- When an ADVANCE PR is approved and released, that amount **reduces the total movie budget once, attributed to the Accountant** (`advance_holder_id`).
- **It is NOT automatic.** The Accountant must **explicitly type** the released amount (and then the spend breakdown) into the budget-breakdown sheet and **save** — per your instruction "shouldn't be automatic… typed by him and saved." The Account's Team can view this breakdown.
- The Accountant then records, manually, the **head/sub-head/department-wise breakdown** of how the advance was spent. These breakdown lines are **reconciliation of the already-deducted advance** — they do **NOT** independently reduce the budget a second time.
- **No-double-count guardrail (sacred):** an expense funded by the advance must **not** also be raised as a direct budget-reducing PR. Direct vendor PRs reduce budget on payment; advance settlements are breakdown-only.

### ⚠️ This reverses the Cash Ledger invariant — read carefully
Today (§21) the rule is *"a release never reduces budget; only entries do."* The model above makes an **advance release reduce the budget**. That is a deliberate change for the advance path. Therefore:
- The two-plane invariant and its tests (`test_cash_ledger_invariant.py`, `verify_cash_ledger_invariant.py`) **must be revised**, not left to silently contradict the new behaviour.
- The **no-double-count principle stays absolute** — only the *timing* of the deduction moves from spend-time to issue-time for advances.

### Decision to confirm before building Phase 4
- **D5 — Budget model:** (a) **Issue-based (recommended, matches your description):** advance reduces budget on release; daily spends are breakdown-only. OR (b) **Spend-based (keep current invariant):** release never touches budget; the manually-typed spends reduce budget under the Accountant's name. **Pick one. The whole budget engine + cash-ledger tests depend on this answer. Do not build Phase 4 until I confirm.**
- **D6 — Cash Ledger fate:** does the ADVANCE-type PR **replace** the lightweight FundRequest→fulfill authorization we built, with the Cash Ledger passbook kept only as the tracking/breakdown view? (Recommended: authorization moves to the PR chain; passbook stays for visibility, its budget treatment updated per D5.)

---

## 6. Phase 5 — Release / payment + PR sheet

- After final approval, **Account's Team → Mark Paid** records the (external) bank payment; PR becomes `PAID` and locks (line items immutable; corrections via a new PR, never edits — preserve the audit story).
- **PR sheet / export** must reproduce the uploaded layout: the header (Company, Movie, PR No, Date), the line-item columns exactly as shown (SR, Party Name, Head of Expenses, Description, Budget, Total Bill Received, Advanced/Paid Till Date, Balance Amt Payable, Amount to be paid now, Pending, CGST, SGST, IGST, TDS, Net Payable, Beneficiary name/number, IFSC, PAN, GST Number, Bill Copy, Aadhaar/GST Copy, Agreement Copy, Remarks), the **Total** row, and the **signature/approval footer** with each role label AND its live status (who approved / pending). Export to PDF/Excel via the existing `api.download` helper.
- The "Pending" column = amount still owed to the party after this PR (Balance Amt Payable − Amount to be paid now) — derive it.

---

## 7. Phase 6 — Notifications, audit, realtime

Follow existing patterns. New notifications: PR raised → first approver; each approval → next approver in the chain ("PR-{no} awaiting your approval"); returned → preparer; fully approved → Account's Team (to pay); paid → preparer + producer. Audit rows for raise / each approval (with role + actor) / return / paid. SSE on a `project:{id}:requisitions` channel so every role's inbox and the approval timeline update live.

---

## 8. Guardrails

- Don't break entry data capture or the Head/Sub-head-from-budget dropdowns.
- Preserve the **no-double-count** principle through every change (it is non-negotiable even as the deduction timing changes per D5).
- The role rename is high-risk: migrate data in the correct order (D-hazard in Phase 1), keep a reversible migration, and verify every guard/route/label after.
- PRs and paid records are immutable once paid; corrections via new objects, never edits.
- Match conventions: FastAPI + SQLAlchemy + Alembic, `require_roles`, audit/notification/SSE patterns, Next.js App Router, Tailwind v4, Shadcn, INR formatters, soft-delete, `bustCache()`.
- Small diffs; commit per phase; pause for review.

## 9. Decision gates — answer these before the matching phase
- **D1, D2** before Phase 1 (route rename; role scope).
- **D3, D4** before Phase 2 (return path; chain configurability).
- **D5, D6** before Phase 4 — **the most important.** (Budget model; Cash Ledger fate.)

## 10. Acceptance criteria (high-level)
1. Roles re-addressed everywhere with no orphaned `cashier`/old-`accountant` references; existing users mapped correctly.
2. An Accountant prepares PR-1 with line items, raises it; it flows Accountant → Audit → EP → Account's Team → Finance Controller → CEO → Producer; each step gates the next; everyone can see who has approved and who is pending.
3. A returned PR goes back to the Accountant with the reason, fixable and re-raisable, with full history intact.
4. After final approval, Account's Team marks it paid; the PR sheet/export matches the uploaded format with the live approval footer.
5. An ADVANCE PR for ₹1 lakh runs the same chain; on release the Accountant manually types it into the budget breakdown; the budget reduces **once** under the Accountant's name (per D5); the spend breakdown is visible to the Account's Team and does **not** reduce the budget a second time.
6. No path produces a double subtraction from the total budget.

**First response I want:** the Phase 0 recon report, plus your answers to **D1, D2** (and ideally D3–D6). Then wait for my "go" before Phase 1.
