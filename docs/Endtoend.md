 # Cine-Ledger — End-to-End Reference

> **Audience**: anyone joining the team who needs the complete picture of how Cine-Ledger works — product, code, and every button.
> **Companion docs**: [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md), [WORKFLOW_AND_UX.md](WORKFLOW_AND_UX.md), [FRONTEND_REDESIGN.md](FRONTEND_REDESIGN.md), [ABOUT.md](ABOUT.md).

---

## Table of Contents

1. [Cover & Quick Map](#1-cover--quick-map)
2. [Architecture & Codebase Layout](#2-architecture--codebase-layout)
3. [Authentication — Login End-to-End](#3-authentication--login-end-to-end)
4. [The Five Roles — Capability Matrix](#4-the-five-roles--capability-matrix)
5. [Admin Portal — Every Screen, Every Button](#5-admin-portal--every-screen-every-button)
6. [Project Lifecycle — From Creation to Assignment](#6-project-lifecycle--from-creation-to-assignment)
7. [Sidebar & Navigation](#7-sidebar--navigation)
8. [Producer Dashboard — Every Tile and Chart](#8-producer-dashboard--every-tile-and-chart)
9. [Executive Producer View](#9-executive-producer-view)
10. [Cashier Workflow — Logging Money](#10-cashier-workflow--logging-money)
11. [Accountant Workflow — Reviewing & Releasing](#11-accountant-workflow--reviewing--releasing)
12. [Entry Lifecycle — The Spine of the Product](#12-entry-lifecycle--the-spine-of-the-product)
13. [Entries Router — Complete Endpoint Catalog](#13-entries-router--complete-endpoint-catalog)
14. [Payment Requisitions](#14-payment-requisitions)
15. [Notifications — How Roles Stay In Sync](#15-notifications--how-roles-stay-in-sync)
16. [Audit Trail](#16-audit-trail)
17. [Realtime, Caching, and the API Client](#17-realtime-caching-and-the-api-client)
18. [Master Button & Action Reference Tables](#18-master-button--action-reference-tables)
19. [Glossary](#19-glossary)
20. [Verification](#20-verification)
21. [The Cash Ledger — Cashier↔Accountant Float Tracking](#21-the-cash-ledger--cashieraccountant-float-tracking)

---

## 1. Cover & Quick Map

**Cine-Ledger** is a Production Finance OS for film/TV producers in India. One team, multiple film projects, one canonical ledger — every rupee of budget, every vendor invoice, every approval, every payment, every department, on one platform, with a role-aware UI per stakeholder.

### Stack snapshot

| Layer | Tech |
|---|---|
| Frontend framework | Next.js 16 App Router |
| Frontend language | React 18 + TypeScript |
| Styling | Tailwind CSS v4 via `@tailwindcss/postcss` |
| UI components | Shadcn/ui + Lucide icons |
| Toasts | Sonner |
| State / auth | React Context + `localStorage` |
| Backend framework | FastAPI |
| Backend language | Python 3.11+ |
| Database | PostgreSQL (JSONB used for `extra_columns`, `custom_taxonomy`, `locations`) |
| ORM | SQLAlchemy |
| Auth | JWT (HS256) via `jose`, password hashing via `passlib` + bcrypt |
| Realtime | Server-Sent Events on `project:{id}:entries` channels |
| Dev ports | Frontend `:3000`, backend `:8000` (proxied through `next.config.ts` rewrites) |

### The five roles in one line each

- **Admin** — operator of the platform. Creates projects, invites users, assigns roles, manages templates.
- **Producer** — portfolio owner. Reads everything across every project; cannot edit entries.
- **Executive Producer (EP)** — project sponsor. Read-only access to Payment Requisitions on assigned projects.
- **Cashier** — money in. Logs expense entries on the projects they're assigned to; bundles them into Payment Requisitions.


- **Accountant** — money out. Reviews, flags, approves, and releases payment on entries across all projects.

### The end-to-end flow at a glance

```
┌──────────┐    invites & assigns       ┌──────────┐
│  ADMIN   │ ─────────────────────────► │  USERS   │
└────┬─────┘                            └────┬─────┘
     │ creates projects                      │ logs in (JWT)
     ▼                                       ▼
┌────────────┐                          ┌──────────┐
│  PROJECT   │  ◄── assigned to ────────│ CASHIER  │ logs entry (PENDING)
└─────┬──────┘                          └────┬─────┘
      │                                      │ Save & Submit
      │                                      ▼
      │                                ┌──────────────┐
      │                                │ UNDER_REVIEW │
      │                                └──────┬───────┘
      │                                       │ ACCOUNTANT
      │                          ┌────────────┴────────────┐
      │                          ▼                         ▼
      │                     ┌─────────┐              ┌──────────┐
      │                     │ FLAGGED │ ◄── fix ────►│ APPROVED │
      │                     └─────────┘              └────┬─────┘
      │                                                   │ Release
      │                                                   ▼
      │                                          ┌──────────────────┐
      │  Producer / EP read aggregates ◄─────────│ PAYMENT_RELEASED │
      │                                          └──────────────────┘
      ▼
┌──────────────────────────────────┐
│  PRODUCER (portfolio dashboards) │
│  EP (read-only PR sheets)        │
└──────────────────────────────────┘
```

**Parallel cash plane (see §21):**

```
┌────────────┐  Release Funds        ┌──────────┐  Request Funds   ┌────────────┐
│ ACCOUNTANT │ ────────────────────► │ CASHIER  │ ───────────────► │ ACCOUNTANT │
└────────────┘  Record Return ◄───── └────┬─────┘     (top-up)     └────────────┘
                                          │  every CASH-mode entry drains float
                                          │  every non-cash entry does NOT
                                          ▼
                                 Cash Ledger passbook
                                 (running balance, per cashier)
```

Two **separate** money planes: the entry workflow above governs the budget; the Cash Ledger here governs the cashier's physical float. They never combine. A bank-transfer entry consumes budget but never drains the cashier's pocket.

---

## 2. Architecture & Codebase Layout

### Repo root

```
Cine-Ledger/
├── frontend/        Next.js 16 app
├── backend/         FastAPI app
└── docs/            this folder
```

### Frontend tree — [frontend/src/app/](../frontend/src/app/)

| Path | Role |
|---|---|
| `layout.tsx` | Root layout — fonts, global styles |
| `Providers.tsx` | Context providers (AuthContext, Toaster, etc.) |
| `ProtectedRoute.tsx` | Role-aware route guard + AppShell wrapper |
| `context/AuthContext.tsx` | JWT + user persisted to localStorage |
| `lib/api.ts` | Fetch wrapper with 30s GET cache, SSE helpers |
| `lib/constants.ts` | `Role` type, `ROLE_HOME`, `ROLE_LABELS` |
| `lib/formatters.ts` | INR formatting helpers |
| `login/page.tsx` | Login route → renders `pages/Login.tsx` |
| `admin/page.tsx` | Admin home → `pages/admin/AdminConsole.tsx` (ProtectedRoute `["admin"]`) |
| `producer/page.tsx` | Producer home → `pages/producer/ProducerDashboard.tsx` |
| `ep/page.tsx` | EP home → `pages/ep/EPExpenseSheet.tsx` |
| `cashier/page.tsx` | Cashier home → `pages/cashier/CashierProjectPicker.tsx` |
| `accountant/page.tsx` | Accountant home → `pages/accountant/AccountantProjectDashboard.tsx` |
| `cashier/projects/[projectId]/...` | Project-scoped cashier routes |
| `accountant/projects/[projectId]/...` | Project-scoped accountant routes |
| `accountant/entries/[entryId]/page.tsx` | Full-screen entry review |
| `components/layout/Sidebar.tsx` | Context-aware sidebar |
| `components/layout/AppShell.tsx` | Header + sidebar layout |
| `components/shared/StatusBadge.tsx` | Entry status badge |
| `components/shared/AuditTrail.tsx` | Vertical timeline component |
| `pages/admin/AdminConsole.tsx` | Admin Console (Users/Projects/Templates tabs) |
| `pages/admin/AdminTemplatesTab.tsx` | Budget Templates tab |
| `pages/producer/ProducerDashboard.tsx` | Portfolio dashboard |
| `pages/ep/EPExpenseSheet.tsx` | EP cross-project PR view |
| `pages/cashier/CashierProjectPicker.tsx` | FY landing → project grid |
| `pages/cashier/CashierExpenseSheet.tsx` | Per-project daily sheet |
| `pages/cashier/AddEntryDrawer.tsx` | Entry create/edit dialog |
| `pages/accountant/AccountantProjectDashboard.tsx` | FY landing for accountants |
| `pages/accountant/AccountantProjectSheet.tsx` | Per-project daily sheet (review) |
| `pages/accountant/AccountantEntryReview.tsx` | Full-screen entry review |
| `pages/Login.tsx` | Login form |
| `pages/shared/CashLedger.tsx` | Shared Cash Ledger passbook (cashier / accountant / producer / EP) — see §21.5 |
| `pages/shared/CashLedgerReleaseDialog.tsx` | Accountant's Release / Record Return dialog — §21.6 |
| `pages/shared/CashLedgerRequestDialog.tsx` | Cashier's Request Funds dialog — §21.7 |
| `cashier/projects/[projectId]/cash-ledger/page.tsx` | Cashier Cash Ledger route wrapper |
| `accountant/projects/[projectId]/cash-ledger/page.tsx` | Accountant Cash Ledger route wrapper |
| `ep/projects/[projectId]/cash-ledger/page.tsx` | EP read-only Cash Ledger |
| `hooks/useProjectStream.ts` | SSE hook; channel union includes `"funds"` for cash plane events |

### Backend tree — [backend/app/](../backend/app/)

| Path | Role |
|---|---|
| `main.py` | FastAPI app bootstrap |
| `config.py` | `Settings` (SECRET_KEY, token expiry, DB URL, etc.) |
| `database.py` | SQLAlchemy session factory |
| `dependencies/auth.py` | `get_current_user`, `require_roles(...)` |
| `routers/auth.py` | `/auth/*` endpoints |
| `routers/users.py` | `/users/*` endpoints (admin-gated) |
| `routers/projects.py` | `/projects/*` endpoints |
| `routers/entries.py` | `/entries/*`, `/projects/{id}/entries`, payment-req stamp |
| `routers/notifications.py` | `/notifications/*` |
| `models/user.py` | `User`, `Role`, `InviteStatus`, `ProjectAssignment` |
| `models/project.py` | `Project` |
| `models/entry.py` | `Entry`, `EntryStatus`, `PaymentMode` |
| `models/audit_log.py` | `AuditLog` |
| `models/notification.py` | `Notification`, `NotificationType` |
| `models/payment_batch.py` | Payment requisition batch metadata |
| `schemas/user.py` | `UserInvite`, `UserUpdate`, `UserOut` |
| `schemas/project.py` | `ProjectCreate`, `ProjectOut`, `ProjectUpdate` |
| `schemas/entry.py` | `EntryCreate`, `EntryUpdate`, `EntryOut` |
| `services/auth_service.py` | password hashing, JWT issue, `authenticate_user` |
| `services/email_service.py` | invite email rendering + SMTP |
| `services/entry_service.py` | entry creation, number assignment, daily-sheet regen |
| `services/notification_service.py` | recipient resolution, fanout |
| `routers/fund_ledger.py` | `/fund-releases/*`, `/fund-requests/*`, `/cash-ledger`, `/cash-position-by-cashier`, `/cashiers` — see §21.4 |
| `models/fund_release.py` | `FundRelease`, `FundDirection` (RELEASE / RETURN) |
| `models/fund_request.py` | `FundRequest`, `FundRequestStatus` (PENDING / FULFILLED / DECLINED) |
| `schemas/fund_ledger.py` | `CashLedgerSummary`, `CashLedgerRow`, `FundReleaseCreate/Out`, `FundRequestCreate/Out`, `CashPositionByCashierRow` |
| `services/entry_math.py` | `entry_spend_amount` — budget plane, all payment modes |
| `services/cash_math.py` | `cash_spent_amount` — cash plane, CASH-mode only (§21.3) |
| `alembic/versions/0019_fund_ledger.py` | Migration that adds `fund_releases` + `fund_requests` tables and the audit/notification FK extensions |

### API client — [frontend/src/app/lib/api.ts](../frontend/src/app/lib/api.ts)

A thin `fetch` wrapper with these methods:

```ts
api.get<T>(path, opts?)   // cached for 30s in-memory
api.post<T>(path, body?)
api.patch<T>(path, body?)
api.put<T>(path, body?)
api.delete<T>(path)
api.upload<T>(path, formData)   // multipart/form-data
api.download(path, filename)
```

Mutations call `bustCache()` to invalidate all cached GETs (or `bustCachePath(prefix)` for surgical busts). Realtime updates arrive via SSE on `project:{project_id}:entries` channels; the client subscribes from the dashboards and sheets, so UI updates without polling when another user changes state.

### Auth dependency chain — [backend/app/dependencies/auth.py](../backend/app/dependencies/auth.py)

```python
get_current_user(creds: HTTPBearer)         # decodes JWT, loads User, 401 if invalid/inactive
    ↓
require_roles(*roles: Role)                 # wraps get_current_user, 403 if role not in roles
    ↓
admin_only = require_roles(Role.ADMIN)      # convenience constant used by users router
```

---

## 3. Authentication — Login End-to-End

### 3.1 The login page — [frontend/src/app/pages/Login.tsx](../frontend/src/app/pages/Login.tsx)

The `/login` route renders this form. There are two fields and one button.

| Element | Type | Required | Placeholder / Default | File:line |
|---|---|---|---|---|
| Email address | `<input type="email">` | yes | `you@production.com` | `Login.tsx:102-113` |
| Password | `<input type="password">` | yes | `••••••••` | `Login.tsx:116-128` |
| **Sign in** button | `<button type="submit">` | — | label flips to `Signing in…` while loading | `Login.tsx:131-137` (label at line 136) |

Submission (`handleSubmit`, `Login.tsx:21-37`):

1. `POST /auth/login` with `{ email, password }`.
2. On success: `login(token, user)` (AuthContext) → `router.push(ROLE_HOME[user.role])`.
3. On error: `toast.error(message)`; error message comes from the `ApiError` raised by the wrapper.

Side panel: marketing card on the left (`md:` and up) — tagline *"Every rupee, every department, every day — on one ledger."*
Support text below the form: `"Need access? Contact your admin."`

### 3.2 AuthContext — [frontend/src/app/context/AuthContext.tsx](../frontend/src/app/context/AuthContext.tsx)

**Storage keys**

- `cine_ledger_token` — raw JWT string
- `cine_ledger_user` — JSON-stringified `AuthUser`

**`AuthUser` shape** (`AuthContext.tsx:6-13`):

```ts
type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "producer" | "executive_producer" | "cashier" | "accountant";
  is_active: boolean;
  project_ids: string[];
};
```

**Context API** (`AuthContext.tsx:15-20`):

```ts
{ user: AuthUser | null; token: string | null;
  login(token, user): void; logout(): void; }
```

**`login()`** (lines 41-46): writes both keys to `localStorage`, then `setState`.
**`logout()`** (lines 48-53): removes both keys, clears state. `ProtectedRoute` then bounces to `/login`.

**SSR safety**: every `localStorage` read is guarded with `typeof window !== "undefined"`, and the provider hydrates from storage inside a `useEffect`, so Next.js SSR doesn't blow up.

### 3.3 Backend `/auth/login` — [backend/app/routers/auth.py](../backend/app/routers/auth.py)

**Request** (`LoginRequest`):
```json
{ "email": "user@example.com", "password": "..." }
```

**Response** (`TokenResponse`):
```json
{
  "access_token": "<jwt>",
  "token_type": "bearer",
  "user": {
    "id": "...", "name": "...", "email": "...", "role": "cashier",
    "is_active": true, "invite_status": "accepted",
    "created_at": "2026-05-18T...", "project_ids": ["..."]
  }
}
```

**Logic** (`auth.py:16-36`):

1. `authenticate_user(db, email, password)` — bcrypt-compares against `User.password_hash`.
2. If no user / wrong password: **401 `"Invalid credentials"`**.
3. If `is_active is False`: **403 `"Account is inactive"`**.
4. If `invite_status == PENDING`: auto-flip to `ACCEPTED` and commit (a user who never clicked the email link still gets accepted on first successful login).
5. `create_access_token(user.id)` → JWT.
6. `get_user_project_ids(user.id)` → list of assigned project IDs.
7. Return `{ access_token, user }`.

### 3.4 JWT details

- **Algorithm**: HS256.
- **Expiry**: 1440 minutes = 24h, set by `ACCESS_TOKEN_EXPIRE_MINUTES` at [backend/app/config.py:9](../backend/app/config.py).
- **Claims**: `sub` (user UUID), `exp` (timestamp).
- **Signing key**: `settings.SECRET_KEY` from `.env`.
- **Password hashing**: `passlib.context.CryptContext(schemes=["bcrypt"])` — see [backend/app/services/auth_service.py](../backend/app/services/auth_service.py) (`hash_password`, `verify_password`, lines 13-18).
- **No refresh token** — tokens live for 24h then the user re-logs in.

### 3.5 Other `/auth` endpoints

| Method + path | Purpose | Auth | Notes |
|---|---|---|---|
| `GET /auth/me` | Echoes current user (`UserOut`). | Bearer | Used by frontend to verify session and pick up updated `project_ids`. |
| `GET /auth/accept-invite?token=...` | Marks invite `ACCEPTED`. | Public | Returns styled HTML success / error page. |
| `GET /auth/decline-invite?token=...` | Sets invite `REJECTED`, `is_active=False`. | Public | Returns styled HTML page. |
| `POST /auth/change-password` | Body: `{ current_password, new_password }`. | Bearer | Verifies current password, re-hashes new one, commits. Returns `{ "message": "Password updated" }`. |

### 3.6 ProtectedRoute — [frontend/src/app/ProtectedRoute.tsx](../frontend/src/app/ProtectedRoute.tsx)

```tsx
<ProtectedRoute allowedRoles={["admin"]}>
  <AdminConsole />
</ProtectedRoute>
```

Behavior (`ProtectedRoute.tsx:21-39`):

1. `mounted` flag guards against SSR hydration mismatch.
2. If `user === null` → render `null` (AuthContext will redirect via effect).
3. If `user.role` is **not** in `allowedRoles` → `router.replace(ROLE_HOME[user.role])`, render `null`.
4. Otherwise wrap children in `<AppShell>...</AppShell>` (header + sidebar).

### 3.7 ROLE_HOME — [frontend/src/app/lib/constants.ts](../frontend/src/app/lib/constants.ts)

```ts
export const ROLE_HOME: Record<Role, string> = {
  admin:              "/admin",
  producer:           "/producer",
  executive_producer: "/ep",
  cashier:            "/cashier",
  accountant:         "/accountant",
};

export const ROLE_LABELS: Record<Role, string> = {
  admin:              "Admin",
  producer:           "Producer",
  executive_producer: "Executive Producer",
  cashier:            "Cashier",
  accountant:         "Accountant",
};
```

### 3.8 End-to-end login sequence

```
1. Unauthenticated user lands on any URL
       │
       ▼  ProtectedRoute / AuthContext
2. Redirects to /login
       │
       ▼  user submits form
3. POST /auth/login   ──►  backend authenticate_user
                              │ bcrypt check
                              │ is_active check
                              │ auto-accept invite
                              │ create_access_token
                              ▼
4.                       { access_token, user } returned
       │
       ▼  AuthContext.login()
5. localStorage.setItem('cine_ledger_token', token)
   localStorage.setItem('cine_ledger_user', JSON.stringify(user))
       │
       ▼
6. router.push(ROLE_HOME[user.role])
       │
       ▼
7. Role home page mounts inside ProtectedRoute → AppShell
   (every subsequent fetch sends `Authorization: Bearer <token>`)
```

Logout: header `Logout` → `AuthContext.logout()` → both localStorage keys removed → `ProtectedRoute` sees `user === null` → redirect to `/login`.

---

## 4. The Five Roles — Capability Matrix

Cells: `✓` = full access, `R` = read-only, `assigned` = limited to projects assigned via `ProjectAssignment`, `own` = limited to entries the user created, `—` = no access.

| Capability | Admin | Producer | Exec. Producer | Cashier | Accountant |
|---|:---:|:---:|:---:|:---:|:---:|
| Log in | ✓ | ✓ | ✓ | ✓ | ✓ |
| View all projects | ✓ | ✓ | assigned (R) | assigned | ✓ |
| Create / edit projects | ✓ | — | — | — | — |
| Invite users | ✓ | — | — | — | — |
| Edit users / assign roles | ✓ | — | — | — | — |
| Manage budget templates | ✓ | — | — | — | — |
| Log entries | — | — | — | ✓ (own) | — |
| Edit entries (PENDING / FLAGGED) | — | — | — | ✓ (own) | — |
| Edit entries (UNDER_REVIEW / FLAGGED) | — | — | — | — | ✓ |
| Delete entries (PENDING only) | — | — | — | ✓ (own) | — |
| Submit entry for review | — | — | — | ✓ | — |
| Approve entry | — | — | — | — | ✓ |
| Flag entry | — | — | — | — | ✓ |
| Release payment | — | — | — | — | ✓ |
| Stamp Payment Requisition | — | — | — | ✓ | ✓ |
| Portfolio dashboard | ✓ | ✓ | — | — | — |
| Per-project sheet | ✓ | ✓ | assigned (R) | assigned | ✓ |
| Read audit trail | ✓ | ✓ | assigned | assigned | ✓ |
| Receive notifications | ✓ | ✓ | ✓ | ✓ | ✓ |
| **Release / Record-Return funds** (§21) | ✓ | — | — | — | ✓ |
| **Request funds** (top-up) | — | — | — | ✓ (own) | — |
| **View Cash Ledger** | ✓ | ✓ (R) | assigned (R) | own | ✓ |
| **See all-cashiers strip** on a project | ✓ | ✓ (R) | assigned (R) | — | ✓ |

### Per-role profile

- **Admin** — single operator of the platform. Logs into `/admin` and lives in the `AdminConsole` (Users / Projects / Budget Templates). Doesn't touch entries; that's a deliberate separation of duties.
- **Producer** — the business owner reading the whole portfolio. Always sees every project. Lands on `/producer` to read 4 KPI cards, an entry pipeline, a productions table, charts, and daily activity. No write access to entries.
- **Executive Producer** — sponsor-level read-only across the Payment Requisition sheet for assigned projects. Lands on `/ep` (`EPExpenseSheet`) with a project dropdown, date strip, and category filter.
- **Cashier** — front-line operator. Lands on `/cashier` → FY landing → project grid → daily sheet. Logs invoices, saves drafts (PENDING), submits for review, bundles approved drafts into a Payment Requisition.
- **Accountant** — financial gatekeeper. Lands on `/accountant` (same FY landing as cashier) → project sheet → entry review. Has the Approve / Flag / Release Payment authority. Can also edit entries in `UNDER_REVIEW` or `FLAGGED` to correct data during review.

---

## 5. Admin Portal — Every Screen, Every Button

Single page: [frontend/src/app/pages/admin/AdminConsole.tsx](../frontend/src/app/pages/admin/AdminConsole.tsx).

### 5.1 Header

- Title: `"Admin Console"` (`AdminConsole.tsx:180`)
- Subtitle: `"Manage projects, users and access"` (`AdminConsole.tsx:183`)
- Tabs (rendered as segmented control, `AdminConsole.tsx:200-214`):
  - **Users**
  - **Projects**
  - **Budget Templates**
- The action button on the right of the header changes based on the active tab:
  - When tab = `users` → `Invite User` (`AdminConsole.tsx:187-189`, UserPlus icon)
  - When tab = `projects` → `New Project` (`AdminConsole.tsx:192-195`, FolderPlus icon)
  - When tab = `templates` → no header action (templates are created from any project's Movie Budget page)

### 5.2 Users tab

Table columns (`AdminConsole.tsx:222-230`):

1. **Name**
2. **Email**
3. **Role** — colored badge using `ROLE_LABELS`
4. **Projects** — comma-separated project codes, or `—`
5. **Invite** — status badge: Pending / Accepted / Rejected (colors at `AdminConsole.tsx:38-42`)
6. **Active** — Shadcn `<Switch>` toggle (`AdminConsole.tsx:261`)
7. **Actions** — pencil + trash icons, only visible on row hover

#### 5.2.1 Invite User dialog (`AdminConsole.tsx:357-391`)

| Field | Required | Notes |
|---|---|---|
| Full Name | yes | text input |
| Email Address | yes | `type="email"` |
| Role | yes | select; admin is **not** offered as an option (`AdminConsole.tsx:374`) |

Buttons:

- **Cancel** (`AdminConsole.tsx:384`) — closes the dialog.
- **Send Invite** (`AdminConsole.tsx:385-387`) — calls `handleInvite` → `POST /users/invite` with `{ name, email, role, project_ids: [] }`. Disables and shows spinner while submitting.

Help text below the form (`AdminConsole.tsx:380-382`):
> *"An email with login credentials will be sent to the invitee."*

Toast on success: *"Invite sent — the user will receive an email with login credentials"*. Form resets, table reloads.

#### 5.2.2 Row actions

| Element | Location | Calls |
|---|---|---|
| Active toggle | `AdminConsole.tsx:261` | `PATCH /users/{id}` body `{ is_active: !is_active }`. Toast: *"User activated"* / *"User deactivated"*. |
| Edit (pencil) | `AdminConsole.tsx:266` | Opens **Edit User** dialog. |
| Delete (trash) | `AdminConsole.tsx:273` | Opens confirmation AlertDialog (`AdminConsole.tsx:100-113`). Title: *"Delete {user.name}?"*. Confirm label: *"Delete user"*. Calls `DELETE /users/{id}` (soft delete via `deleted_at`). |

#### 5.2.3 Edit User dialog (`AdminConsole.tsx:394-444`)

| Field | Notes |
|---|---|
| Full Name | text |
| Role | select, admin excluded |
| Projects | **conditional**: appears only when role is `executive_producer` or `cashier` (`AdminConsole.tsx:414-434`). Checkbox list of all active projects, scrollable max-height 160px. Switching role to producer or accountant clears the project list. |

Buttons:

- **Cancel** (`AdminConsole.tsx:436`)
- **Save Changes** (`AdminConsole.tsx:437-439`) — `PATCH /users/{id}` with `{ name, role, project_ids }`. Backend deletes old `ProjectAssignment` rows and inserts new ones in one transaction.

### 5.3 Projects tab

Table columns (`AdminConsole.tsx:302-310`):

1. **Project** — name
2. **Code**
3. **Budget** — INR formatted (e.g. `₹12,000,000`)
4. **Active** — `Active` / `Inactive` badge
5. **Actions** — pencil icon on hover

#### 5.3.1 Create Project dialog (`AdminConsole.tsx:447-471`)

| Field | Required | Placeholder |
|---|---|---|
| Project Name | yes | `e.g. Ranam` |
| Project Code | yes | `e.g. SVC-71` |
| Total Budget (₹) | yes | `e.g. 12000000`, `min="0"`, `type="number"` |

Buttons:

- **Cancel** (`AdminConsole.tsx:464`)
- **Create Project** (`AdminConsole.tsx:465-467`) — `POST /projects` with `{ name, code, budget_total }`. Toast: *"Project created"*. Form resets, table reloads.

#### 5.3.2 Edit Project dialog (`AdminConsole.tsx:474-508`)

Fields:

- Project Name
- Total Budget (₹)
- Production House Name
- Accountant Email
- Active toggle (Shadcn `<Switch>`)

Buttons:

- **Cancel** (`AdminConsole.tsx:500`)
- **Save Changes** (`AdminConsole.tsx:501-503`) — `PATCH /projects/{id}`.

### 5.4 Budget Templates tab — [frontend/src/app/pages/admin/AdminTemplatesTab.tsx](../frontend/src/app/pages/admin/AdminTemplatesTab.tsx)

Table columns (`AdminTemplatesTab.tsx:91-99`):

1. **Name**
2. **Type** — icon + label `"Workbook"` or `"Section"`
3. **Description**
4. **Updated** — date
5. **Actions** — pencil + trash

Buttons / actions:

| Button | Location | Behavior |
|---|---|---|
| Edit (pencil, `title="Rename"`) | `AdminTemplatesTab.tsx:120-128` | Opens **Edit template** dialog (`:143-161`). Fields: Name (required), Description. **Save** → `PATCH /movie-budget-templates/{id}` body `{ name, description }`. Toast: *"Template updated"*. |
| Delete (trash, `title="Delete"`) | `AdminTemplatesTab.tsx:129-135` | Opens AlertDialog (`:163-180`). Title: *"Delete '{template.name}'?"*. Description: *"The template will be removed permanently. Projects that already applied this template are unaffected."* Confirm = red destructive `Delete`. Calls `DELETE /movie-budget-templates/{id}`. Toast: *"Template deleted"*. |

Empty state:
> *"No movie-budget templates saved yet. Create one from any project's Movie Budget page."*

### 5.5 Invite-email pipeline

[backend/app/routers/users.py](../backend/app/routers/users.py) (`POST /users/invite`, `users.py:49-92`):

1. Validate email isn't already in `users`.
2. `temp_password = secrets.token_urlsafe(12)` — random URL-safe base64.
3. `invite_token = secrets.token_urlsafe(24)` — used in accept/decline URLs.
4. Create `User` row with:
   - `password_hash = hash_password(temp_password)`
   - `invite_status = InviteStatus.PENDING`
   - `invite_token = invite_token`
   - `role = body.role`, `is_active = True`
5. For each `project_id` in payload: insert a `ProjectAssignment`.
6. `send_invite_email(...)` ([backend/app/services/email_service.py](../backend/app/services/email_service.py)).

**Email** (subject + body, `email_service.py:23-139`):

- Subject: `"You have been invited to join Cine Ledger as {role_label}"`.
- Body (HTML): greeting → credentials box (email + temp password in monospace) → security note → CTA button `Accept invitation →` (links to `/api/v1/auth/accept-invite?token=...`) → fallback link `Not interested? Decline this invitation`.

### 5.6 Admin endpoints — full table

| Method + path | Auth | Purpose |
|---|---|---|
| `GET /users` | `admin_only` | List all users (excluding soft-deleted). |
| `POST /users/invite` | `admin_only` | Create user + send invite email. |
| `PATCH /users/{user_id}` | `admin_only` | Update `name`, `role`, `is_active`, replace `project_ids`. |
| `DELETE /users/{user_id}` | `admin_only` | Soft-delete (sets `deleted_at`). |
| `POST /projects` | `require_roles(Role.ADMIN)` | Create project. |
| `PATCH /projects/{project_id}` | admin | Update name, budget, production house, accountant email, active. |
| `GET /projects` | any authenticated | Role-filtered list (see §6.3). |
| `GET /projects/{project_id}` | any with access | Project detail. |
| `PUT /projects/{project_id}/extra-columns` | admin | Define per-project custom columns. |
| `GET/PUT /projects/{project_id}/custom-taxonomy` | admin | Manage expense taxonomy. |
| `GET/PUT /projects/{project_id}/locations` | admin | Manage shoot locations. |
| `PATCH /movie-budget-templates/{id}` | admin | Rename / re-describe a template. |
| `DELETE /movie-budget-templates/{id}` | admin | Delete template. |
| `GET /auth/me` | bearer | Echo `UserOut`. |
| `POST /auth/change-password` | bearer | Self-service password change. |

---

## 6. Project Lifecycle — From Creation to Assignment

### 6.1 Project model — [backend/app/models/project.py](../backend/app/models/project.py)

```python
class Project(Base):
    id: str                      # UUID PK
    name: str                    # max 200
    code: str                    # max 50, unique
    regulation_number: int       # default 1 (multi-version film support)
    budget_total: Decimal        # non-negative
    production_house_name: str   # max 300, default ""
    accountant_email: str        # max 200, default ""
    is_active: bool              # default True
    extra_columns: list          # JSONB — user-added column definitions
    custom_taxonomy: dict        # JSONB — project-scoped expense taxonomy
    locations: list              # JSONB — shoot locations with day counts
    next_payment_req_no: int     # per-project PR counter, default 1
    created_at: datetime
    updated_at: datetime
```

### 6.2 ProjectAssignment — [backend/app/models/user.py](../backend/app/models/user.py) (lines 51-66)

```python
class ProjectAssignment(Base):
    id: str            # UUID PK
    user_id: str       # FK users.id CASCADE
    project_id: str    # FK projects.id CASCADE
    created_at: datetime
    # UNIQUE (user_id, project_id)
```

### 6.3 Visibility rules — [backend/app/routers/projects.py](../backend/app/routers/projects.py)

`GET /projects` filtering (lines 79-103, paraphrased):

- `Role.ADMIN`, `Role.PRODUCER`, `Role.ACCOUNTANT` → list **all** projects (no filter).
- `Role.CASHIER`, `Role.EXECUTIVE_PRODUCER` → join `ProjectAssignment` on `user_id == current.id`, only those projects.

Each `ProjectOut` includes computed `total_spent` and `entry_count` via a `_batch_project_stats()` helper (two `GROUP BY` queries — see the 2026-05-18 N+1 fix in repo memory).

**Cash-plane fields on `ProjectOut`** (added by the Cash Ledger feature — see §21):

```python
total_spent     # Plane A — Σ net_payable over ALL entries, every payment_mode
gross_released  # Plane B — Σ FundRelease(RELEASE) for the project
total_returned  # Plane B — Σ FundRelease(RETURN)
net_advance     # gross_released − total_returned
cash_spent      # Plane B — Σ net_payable over CASH-mode entries ONLY
cash_in_hand    # net_advance − cash_spent   ← what the producer's "Cash in Hand" tile shows
```

These five fields are **distinct from each other and from `total_spent`** — never combine them with budget figures. The harmonized spend helper for Plane A is `entry_math.entry_spend_amount_expr()`; the Plane B helper is `cash_math.cash_spent_amount_expr()`. See §21.3.

### 6.4 The full sequence — admin to working user

```
1. Admin opens /admin → Projects tab → "New Project"
   Fills Name / Code / Total Budget → POST /projects
       │
       ▼
2. Project row created (is_active=True, next_payment_req_no=1)
   Admin can later open Edit Project to set production house name,
   accountant email, or deactivate.
       │
       ▼
3. Admin switches to Users tab → "Invite User"
   Fills Name / Email / Role → POST /users/invite
       │
       ▼  (backend)
   User row created with invite_status=PENDING,
   temp_password emailed, invite_token issued.
       │
       ▼
4. Invitee receives email → clicks "Accept invitation →"
   GET /auth/accept-invite?token=... → invite_status=ACCEPTED
   (or skips this step — login auto-accepts a PENDING invite anyway)
       │
       ▼
5. Admin re-opens user row → Edit
   If role is cashier or executive_producer:
     Project checkboxes appear → admin ticks the right ones
     → PATCH /users/{id} body { project_ids }
   Backend deletes old assignments, inserts new ones.
       │
       ▼
6. User opens /login → enters email + temp password
   POST /auth/login → JWT + UserOut returned (includes project_ids)
       │
       ▼
7. Frontend stores token+user, routes to ROLE_HOME[role]
   Cashier/EP now sees only assigned projects in their picker.
```

---

## 7. Sidebar & Navigation

Component: [frontend/src/app/components/layout/Sidebar.tsx](../frontend/src/app/components/layout/Sidebar.tsx).

The sidebar reads three signals to build its link list:

1. **`pathname`** (from `usePathname()`).
2. **`user.role`** (from AuthContext).
3. Whether the path matches `/cashier/projects/{id}/...` or `/accountant/projects/{id}/...` — when yes, the sidebar enters "in-project mode".

### 7.1 Outside-project mode

| Role | Links |
|---|---|
| Admin (`Sidebar.tsx:99-100`) | **Admin Console** → `/admin` |
| Producer (`Sidebar.tsx:102-103`) | **Dashboard** → `/producer` |
| Executive Producer (`Sidebar.tsx:105-111`) | **Payment Requisitions** → `/ep`, **Assets** → `/assets` |
| Cashier (`Sidebar.tsx:113-115`) | **Projects** → `/cashier` |
| Accountant | **Projects** → `/accountant` |

### 7.2 In-project mode (`Sidebar.tsx:42-92`)

When inside `/cashier/projects/{id}` or `/accountant/projects/{id}` the sidebar swaps to a structured nav:

```
← All Projects                       (lines 46-48)

PLAN                                 (lines 50-55)
  • Total Movie Budget   → {base}/budget
  • Movie Budget         → {base}/movie-budget
  • Shoot Schedules      → {base}/daily-budget

EXECUTE                              (lines 63-73)
  • New Payment Requisition
       Accountant: exact match {base}  (end=true)
       Cashier:   → {base}/expenses
  • Pending PR           → {base}/pending-pr
  • PR Sheets            → {base}/assets

CASH                                 (added by the Cash Ledger feature — see §21)
  • Cash Ledger          → {base}/cash-ledger

TRACK                                (lines 75-83)
  • Budget Breakdown
       Accountant: → {base}/breakdown
       Cashier:   exact match {base}   (end=true)
  • Inventory            → {base}/inventory
```

`{base}` = `/cashier/projects/{id}` or `/accountant/projects/{id}` depending on role. The CASH group sits between EXECUTE and TRACK — Plane B is deliberately separated from EXECUTE (which carries the PR workflow on Plane A).

### 7.3 Active-state styling (`Sidebar.tsx:189-210`)

For each link:

- If `end === true` → highlight when `pathname === item.to`.
- Otherwise → highlight when `pathname.startsWith(item.to)`.

Active link styling: left rail in brand blue, bold font weight, stronger text color. Inactive links use muted foreground.

### 7.4 "← All Projects" back link

Always rendered at the top of the in-project sidebar. `to` is the role's `ROLE_HOME` (`/cashier` or `/accountant`), which lands the user back on the FY picker.

---

## 8. Producer Dashboard — Every Tile and Chart

File: [frontend/src/app/pages/producer/ProducerDashboard.tsx](../frontend/src/app/pages/producer/ProducerDashboard.tsx). Mount fetches run via `Promise.all` (per the 2026-05-18 fix) and the page renders skeletons while `isLoading` is true.

### 8.1 KPI cards (lines 235-340)

Responsive grid: 2 columns on mobile, 4 columns on `xl`.

| # | Title | Value formula | Subline | Tone | Icon |
|---|---|---|---|---|---|
| 1 | **Portfolio Budget** | Σ `project.budget_total` across all projects | `"{N} production(s)"` | Info (blue) | `TrendingUp` |
| 2 | **Total Spent** | Σ `project.total_spent` across all projects | `"X% consumed"` of portfolio budget | `≥ 85%` Danger / `≥ 60%` Warning / else Neutral | `TrendingUp` |
| 3 | **Flagged Entries** | Count of entries where `status = flagged` | `"need attention"` if `> 0` else `"all clear"` | Danger if `> 0` else Success | `AlertTriangle` |
| 4 | **Released Today** | Σ `net_payable` for entries with `status=payment_released` and `released_at` today | `"payments disbursed"` | Success (green) | `CheckCircle` |

The "released today" tile relies on `released_date_from={today}` (not `date_from`) on `/entries`, per the 2026-05-18 backend addition.

### 8.1b Cash position sub-section (added by the Cash Ledger feature)

Below the 4-tile KPI grid, a separately-styled "Cash position (portfolio-wide)" panel with a dashed border + muted background renders two tiles:

| Tile | Value |
|---|---|
| **Released to Cashiers** | Σ `project.net_advance` across all projects. Subline: *"net advance held by cashiers (release − returns)"*, and *"of which returned: ₹X"* when `total_returned > 0`. |
| **Cash in Hand** | Σ `project.cash_in_hand` across all projects (uses CASH-mode entries only — bank/UPI/cheque entries don't drain). Tile flips red if the portfolio total goes negative. |

Italic caption beneath: *"Internal float between HO and cashiers — not part of budget burn."* This panel is **visually distinct** from the budget KPIs above so a reader cannot conflate a released-cash figure with a budget figure. See §21.1 for the two-plane invariant.

### 8.2 Entry pipeline (lines 342-392)

5-column grid: **Pending / Under Review / Approved / Flagged / Released**. Each column shows:

- Status label + colored dot
- Count of entries (large number)
- Total `net_payable` for that status

A "Total entries" counter sits at the bottom of the strip.

### 8.3 Shoot Burn card (lines 394-397)

Renders `ShootBurnDashboardCard` — live per-project burn-rate widget (Phase C feature).

### 8.4 Productions table (lines 400-485)

Sortable list of all projects.

Columns:

- Project Name + Code + Entry Count
- Budget (muted)
- Spent (colored by tone)
- Burn bar (visual %) + percentage text

Hover actions on each row:

- **Sheet icon** → `/projects/{id}/sheet/{today}` (jump to today's daily sheet)
- **Chevron** → drill into project landing

Sort buttons (`ProducerDashboard.tsx:407-415`) — click to toggle desc/asc:

- **Burn** (default sort)
- **Spent**
- **Budget**
- **Name**

### 8.5 Daily Activity panel (lines 487-554)

Right rail.

- **Date picker** (`:493-508`) — popover calendar, only past dates allowed (you can't pre-record tomorrow's activity).
- **Entry list** (`:524-540`) — grouped by department, top 7 departments shown, each row = icon + department name + total.
- **View full day sheet** button → `/producer/daily/{date}`.

### 8.6 Charts (lines 557-668)

1. **Spend by Category** — horizontal bar chart, top 8 categories by total `net_payable`.
2. **Budget vs. Spent** — grouped bar chart per project (two bars: budget vs. spent).

### 8.7 Endpoints used (lines 90-103)

| Call | Purpose |
|---|---|
| `GET /projects` | List all projects with `total_spent`, `entry_count`. |
| `GET /entries/stats` | Aggregate counts/amounts by status and top categories. |
| `GET /entries?status=payment_released&released_date_from={today}&limit=500` | Today's released. |
| `GET /entries?date_from={date}&date_to={date}&limit=500` | Daily activity entries. |

---

## 9. Executive Producer View

File: [frontend/src/app/pages/ep/EPExpenseSheet.tsx](../frontend/src/app/pages/ep/EPExpenseSheet.tsx). Route: `/ep`.

### 9.1 Purpose

A **read-only cross-project Payment Requisitions** sheet. The EP doesn't author or approve anything; they need a window into what cashiers and accountants are doing on the projects they sponsor.

### 9.2 Header (lines 48-77)

- Title: **"Payment Requisitions"**
- Project dropdown — visible if the EP is assigned to more than one project; switches the table's `project_id` filter.
- `DateStripNav` — date pager.
- Category filter — same dropdown used by cashier/accountant.
- **Cash Ledger link** (added by the Cash Ledger feature) — small button next to the category filter that deep-links to `/ep/projects/{selectedProject}/cash-ledger` (read-only view of the cashier float passbook — §21).

### 9.3 Body

The same `ExpenseSheetTable` component used by cashier and accountant, but mounted in read-only mode: no edit pencils, no Save button, no Approve/Flag actions.

### 9.4 Sidebar extras

EPs also see **Assets** → `/assets` in the sidebar — a cross-project view of PR sheets they can browse.

---

## 10. Cashier Workflow — Logging Money

### 10.1 Project picker — [frontend/src/app/pages/cashier/CashierProjectPicker.tsx](../frontend/src/app/pages/cashier/CashierProjectPicker.tsx)

`/cashier` lands on an FY (Financial Year) picker.

**Mode A — FY picker**: tiles for each FY with aggregate stats (entry count, total spent).
**Mode B — Project grid**: click an FY → grid of project cards (1 col / 2 col sm / 3 col xl). Each card:

- Project name + code
- Entry count
- Budget consumption bar
- Total spent

Click a card → `/cashier/projects/{id}` (the expense sheet).

### 10.2 Cashier expense sheet — [frontend/src/app/pages/cashier/CashierExpenseSheet.tsx](../frontend/src/app/pages/cashier/CashierExpenseSheet.tsx)

Route: `/cashier/projects/{projectId}`.

#### Header actions (lines 134-142)

- **Log Entry** button (`+` icon) — opens `AddEntryDrawer` for a brand-new entry.
- Tooltip next to *Next PR* badge explains *"Status and PR are independent"* — status (Pending → Released) and PR-stamp move on their own clocks.
- **Cash Ledger** link in the sidebar under the new **CASH** group → `/cashier/projects/{id}/cash-ledger`. From there the cashier can **Request Funds** for a top-up (§21.7).

#### Filter bar (lines 145-203)

- **Next PR badge** (`:147-151`) — shows the next Payment Requisition number that will be assigned when the user clicks Save all.
- **Save all ({count})** button (`:154-163`) — labelled with the count of unstamped entries; disabled when `count === 0`. Opens a "Bundle as Payment Requisition" confirm dialog. On confirm: `POST /projects/{id}/payment-requisitions/stamp` with `{ entry_ids: [...] }`. Project's `next_payment_req_no` advances.
- **Date navigation** (`:165-172`) — `DateStripNav` for picking a day.
- **Category filter** (`:174-182`) — dropdown.
- **Entry mode toggle** (`:184-203`) — Form (default) or Spreadsheet.

#### Form mode

Table columns: `#`, Date, Description/Vendor, Category, Net Payable, Status badge.

Row hover actions:

- **Edit** (pencil) — opens `AddEntryDrawer` pre-filled with the entry.
- **Delete** (trash) — confirms, then `DELETE /entries/{id}`. Only allowed for **PENDING** entries owned by the cashier.

#### Spreadsheet mode

Inline editable grid mirroring every column in the entry schema. Save persists the batch via `PATCH /entries/{id}` for each changed row.

### 10.3 Add Entry drawer — [frontend/src/app/pages/cashier/AddEntryDrawer.tsx](../frontend/src/app/pages/cashier/AddEntryDrawer.tsx)

This dialog is the heart of cashier work. All fields map 1:1 to `EntryCreate` ([backend/app/schemas/entry.py](../backend/app/schemas/entry.py) lines 15-47).

#### Classification

| Field | Type | Required | Notes |
|---|---|---|---|
| `entry_date` | date | yes | Day of transaction. |
| `head_of_expense` | string | yes | Taxonomy level 1 (e.g. "Labour", "Equipment"). |
| `sub_head_of_expense` | string | yes | Taxonomy level 2 under the head. |
| `particular_name` | string | no | Specific line item. |
| `budget_line_id` | string | no | Link to a budget line; auto-fills head/sub/particular/category from the line. |

#### Party & Description

| Field | Type | Required | Notes |
|---|---|---|---|
| `vendor_name` | string | yes | Party/payee. |
| `category` | string | yes | Mirror of `head_of_expense` (Excel back-compat). |
| `description` | string | yes | Invoice / transaction description. |
| `department` | string | no | e.g. "Art", "Sound". |

#### Financial

| Field | Type | Default | Constraint |
|---|---|---|---|
| `budget_allocated` | Decimal | 0 | ≥ 0 |
| `total_bill_amount` | Decimal | required | > 0 |
| `advance_paid` | Decimal | 0 | ≥ 0 |
| `amount_to_be_paid` | Decimal | required | ≥ 0 |
| `cgst_rate` | Decimal | 0 | 0-100 |
| `sgst_rate` | Decimal | 0 | 0-100 |
| `igst_rate` | Decimal | 0 | 0-100 |
| `cgst_amount` | Decimal | 0 | auto-calculated from rate |
| `sgst_amount` | Decimal | 0 | auto-calculated from rate |
| `igst_amount` | Decimal | 0 | auto-calculated from rate |
| `gst_amount` | Decimal | 0 | rolled-up CGST + SGST + IGST |
| `tds_rate` | Decimal | 0 | 0-100 |
| `tds_amount` | Decimal | 0 | computed |

**Net Payable formula** (derived on backend, displayed on review screen):

```
net_payable = amount_to_be_paid + gst_amount - tds_amount
```

#### Banking & Compliance

| Field | Type | Required | Notes |
|---|---|---|---|
| `bank_account_name` | string | for non-cash | Beneficiary name. |
| `bank_account_number` | string | for non-cash | |
| `ifsc_code` | string | for non-cash | |
| `pan_number` | string | for compliance | |
| `gst_number` | string | for compliance | |
| `payment_mode` | enum | yes | `CASH` / `BANK_TRANSFER` / `CHEQUE` / `UPI` |
| `has_bill_copy` | bool | no | Flag (document uploaded separately). |
| `has_aadhar_gst_copy` | bool | no | Flag. |
| `has_agreement_copy` | bool | no | Flag. |

#### Extra columns

`extra: dict` — populated based on project-scoped `extra_columns` definitions (key/label/kind=text|number|formula).

#### Documents

Three attachable doc types; upload after entry creation via `POST /entries/{id}/documents` (multipart):

1. **Bill Copy** (`bill_copy`)
2. **Aadhar / GST Copy** (`aadhar_gst_copy`)
3. **Agreement Copy** (`agreement_copy`)

#### Buttons

| Button | Behavior |
|---|---|
| **Save** | `POST /projects/{projectId}/entries` (status = PENDING). Then uploads selected documents. Toast: *"Entry saved as draft"*. |
| **Save (on edit)** | `PATCH /entries/{entryId}`. Toast: *"Entry updated"*. Audit log entry: `"Entry updated"`. |
| **Save & Submit** | `PATCH` to persist any final changes, then `POST /entries/{entryId}/submit` → status flips to UNDER_REVIEW. `submitted_at` recorded; `flag_note` cleared. Accountants notified. Toast: *"Entry submitted for review"*. |
| **Cancel** | Closes the drawer without saving. |

> ⚠️ **No auto-save.** Drafts only persist when the user clicks Save (or Save & Submit). This is a deliberate product decision: every save is a conscious commit, no surprise writes. See [feedback_no_autosave.md](../../../.claude/projects/c--Users-pc-Downloads-Cine-Ledger/memory/feedback_no_autosave.md).

#### Overspend warning (added by the Cash Ledger feature)

When the drawer opens, it pulls the cashier's current `cash_in_hand` from `GET /projects/{id}/cash-ledger?cashier_id={self}`. If the entry's `net_payable` would push the float negative, a yellow callout appears under the Net Payable row:

> *Heads-up: this entry exceeds your cash in hand by ₹X. Current float: ₹Y. You can still save — consider requesting a top-up from the accountant via the Cash Ledger page.*

**The warning fires only when `payment_mode === "cash"`** — a bank-transfer / cheque / UPI entry never drains the cashier's pocket, so it never warns. Strictly informational, never blocks save.

#### Validation

- `vendor_name`, `category`, `description` cannot be blank.
- `total_bill_amount` must be `> 0`.
- All monetary fields `≥ 0`.
- All rate fields `0 ≤ x ≤ 100`.

#### Entry number assignment

Per-project sequence (`MAX(entry_number) + 1` for the project), implemented in [backend/app/services/entry_service.py](../backend/app/services/entry_service.py) lines 70-94 with jittered retry on unique-constraint collisions for concurrent inserts.

---

## 11. Accountant Workflow — Reviewing & Releasing

### 11.1 Project picker

`/accountant` lands on the same FY picker as the cashier (`AccountantProjectDashboard`). Project grid drills into `/accountant/projects/{id}`.

The in-project sidebar also exposes the **Cash Ledger** under the CASH group → `/accountant/projects/{id}/cash-ledger`. From there the accountant can:

- Pick a cashier from the dropdown (defaults to the first assigned cashier).
- See the *"All cashiers on this project"* strip with each cashier's `cash_in_hand` — **negative balances flagged red**, so a single cashier's overdraft is never hidden by another's surplus.
- Click **Release Funds** (or toggle Direction to Return) to record a cash movement (§21.6).
- Watch passbook updates live via the new `project:{id}:funds` SSE channel.

See §21 for the full Cash Ledger reference.

### 11.2 Accountant project sheet — [frontend/src/app/pages/accountant/AccountantProjectSheet.tsx](../frontend/src/app/pages/accountant/AccountantProjectSheet.tsx)

Differences from cashier sheet:

| Aspect | Cashier | Accountant |
|---|---|---|
| Default selected date | Today | **Most recent date with entries** (lines 46-55) — falls back to today if none. |
| Default mode | last user choice | last user choice (Form / Spreadsheet) |
| Row action: Flag | not available | **Available** — opens a dialog with a reason textarea, then `POST /entries/{id}/flag` (lines 73-82). |
| Category filter | yes | yes |

### 11.3 Entry review screen — [frontend/src/app/pages/accountant/AccountantEntryReview.tsx](../frontend/src/app/pages/accountant/AccountantEntryReview.tsx)

Full-screen page rendered at `/accountant/entries/{entryId}`.

#### Left panel — Fact sheet (lines 144-188)

- Entry description (heading) + status badge
- Flag note (red callout) if status is FLAGGED
- **Classification** — Date, Party Name, Head of Expenses, Department, Payment Mode
- **Financial (cols D–K)**:
  - D — Budget
  - E — Total Bill
  - F — Advance Paid
  - G — Balance Payable
  - H — Amount to Pay
  - I — GST
  - J — TDS
  - **K — Net Payable** (highlighted in bold)
- **Banking & Compliance (cols L–R)**:
  - L — Beneficiary
  - M — Account #
  - N — IFSC
  - O — PAN
  - P — GST Reg.
  - Q — Bill Copy (✓/✗)
  - R — Aadhar/GST Copy (✓/✗)
  - Agreement Copy (✓/✗)
- **Audit Trail** — vertical timeline (see §16).

#### Right panel — Document viewer (lines 190-227)

- Tabbed viewer (one tab per attached document type).
- iframe / image renderer.

#### Action bar (lines 230-249)

Visible only when status ∈ {PENDING, UNDER_REVIEW, APPROVED}.

| Status when shown | Buttons | Endpoint | Result |
|---|---|---|---|
| PENDING or UNDER_REVIEW | **Flag** (red outline) | `POST /entries/{id}/flag` body `{ note }` | Status → FLAGGED. `flag_note` saved. Cashier notified. |
| PENDING or UNDER_REVIEW | **Approve** (green) | `POST /entries/{id}/approve` | Status → APPROVED. `reviewed_by_id`, `reviewed_at` set. If was PENDING, `submitted_at` backfilled to `now()` and audit log records `"Approved (from pending — accountant short-circuit)"`. Cashier + EPs + producers notified. |
| APPROVED | **Release Payment** (dark green) | `POST /entries/{id}/release-payment` | Status → PAYMENT_RELEASED. `released_at` set. Cashier + EPs notified (unless in an unreleased payment batch — see §14). |

Confirmation dialogs:

- **Approve confirm**: *"Approve {description} from {vendor_name} for {net_payable}?"*
- **Release confirm**: *"Release {net_payable} to {bank_account_name or vendor_name}? This action is final."*

#### Edit permission (accountant)

Accountants may edit entries while status is `UNDER_REVIEW` or `FLAGGED` (via the same drawer) — useful to correct typos or fill in a missing PAN without bouncing back to the cashier.

---

## 12. Entry Lifecycle — The Spine of the Product

### 12.1 Statuses — [backend/app/models/entry.py](../backend/app/models/entry.py) (lines 11-16)

```python
class EntryStatus(str, PyEnum):
    PENDING            = "pending"
    UNDER_REVIEW       = "under_review"
    APPROVED           = "approved"
    FLAGGED            = "flagged"
    PAYMENT_RELEASED   = "payment_released"
```

There is **no REJECTED** status. The model is "flag with reason, fix, resubmit" — destructive rejection would lose audit context.

### 12.2 State machine

```
              create
                │
                ▼
           ┌─────────┐    submit     ┌──────────────┐    approve    ┌──────────┐
           │ PENDING │──────────────►│ UNDER_REVIEW │──────────────►│ APPROVED │
           └─────┬───┘               └──────┬───────┘               └─────┬────┘
                 │                          │                             │
       approve   │                          │ flag                        │ release-payment
   (short-circuit)                          │                             │
                 │                          ▼                             ▼
                 │                     ┌─────────┐               ┌──────────────────┐
                 └────────────────────►│ FLAGGED │               │ PAYMENT_RELEASED │
                                       └────┬────┘               └──────────────────┘
                                            │ edit + submit
                                            ▼
                                       UNDER_REVIEW
```

- **Cashier** drives the `submit` arrow.
- **Accountant** drives `approve`, `flag`, `release-payment`, and may edit while UNDER_REVIEW or FLAGGED.
- **Cashier** can edit while PENDING or FLAGGED (own entries only).
- PENDING → APPROVED is allowed as a short-circuit; audit log records the deviation.

### 12.3 Field-to-Excel column mapping

The product was modelled on a legacy expense Excel; columns A–R map exactly:

| Col | Field | Description |
|---|---|---|
| A | `vendor_name` | Party / vendor name |
| B | `category` (= `head_of_expense`) | Head of Expense |
| C | `description` | Item description |
| D | `budget_allocated` | Budget allocated |
| E | `total_bill_amount` | Total invoice amount |
| F | `advance_paid` | Advance paid |
| G | `balance_amt_payable` | E − F (derived) |
| H | `amount_to_be_paid` | Amount to pay after advance |
| I | `gst_amount` | CGST + SGST + IGST |
| J | `tds_amount` | TDS |
| **K** | `net_payable` | **H + I − J** |
| L | `bank_account_name` | Beneficiary |
| M | `bank_account_number` | A/c # |
| N | `ifsc_code` | IFSC |
| O | `pan_number` | PAN |
| P | `gst_number` | GST Reg. |
| Q | `has_bill_copy` | Bill attached? |
| R | `has_aadhar_gst_copy` | Aadhar/GST attached? |
| — | `has_agreement_copy` | Agreement attached? |

### 12.4 Soft deletes

`Entry.deleted_at` (nullable). Hard delete never happens — every query filters `deleted_at IS NULL`, audit logs survive, and the entry row is permanent.

### 12.4b `payment_mode` drives the cash-plane split (Cash Ledger feature)

Every entry has a `payment_mode` (CASH / BANK_TRANSFER / CHEQUE / UPI). Since the Cash Ledger feature, this field carries two-plane semantics:

- **Budget plane (Plane A)** — every non-deleted entry counts in `budget_spent`, regardless of `payment_mode`. The vendor got paid; the project's budget went down by that much.
- **Cash plane (Plane B)** — only `payment_mode = CASH` entries count in `cash_spent`. Non-cash modes are wired from HO's bank account and never touch the cashier's physical float.

A cashier given ₹1L who pays ₹40k props in cash and ₹50k camera by bank transfer ends up with ₹60k in hand (not ₹10k). See §21.1 for the worked example and §21.3 for the two spend helpers (`entry_math` vs `cash_math`).

### 12.5 Per-project entry numbers

`Entry.entry_number` is unique per project. Service assigns `MAX(entry_number) + 1` for the project; on `IntegrityError` from concurrent insertion, retries with jittered backoff (`entry_service.py:70-94`).

### 12.6 Worked example — a vendor invoice

Scenario: set-decorator invoice on project `RANAM` for ₹50,000 + 18% IGST.

```
─── Day 1, 14:00 ──────────────────────────────────────────────────────
Cashier logs in → /cashier → opens RANAM → "Log Entry"
Fills:
  head_of_expense   = "Production Design"
  sub_head          = "Set Decoration"
  particular_name   = "Decoration Materials — Paint & Fabrics"
  vendor_name       = "ABC Set Decor Pvt Ltd"
  category          = "Production Design"
  description       = "Paint and fabric for set decor"
  total_bill_amount = 50,000.00
  advance_paid      = 0.00
  amount_to_be_paid = 50,000.00
  igst_rate         = 18
  igst_amount       = 9,000.00   (auto)
  gst_amount        = 9,000.00
  tds_rate          = 0          tds_amount = 0
  net_payable       = 59,000.00
  bank_account_name = "ABC Set Decor Pvt Ltd"
  bank_account_number / ifsc / pan / gst_number filled
  payment_mode      = BANK_TRANSFER
Attaches Bill Copy + Agreement Copy → clicks Save & Submit
  POST /projects/RANAM/entries        (status=PENDING, entry_number=1002)
  POST /entries/{id}/documents x2     (multipart uploads)
  POST /entries/{id}/submit           (status=UNDER_REVIEW, submitted_at=now)
Audit log: "Entry created" → "Submitted for review"
Notifications fired → all ACCOUNTANT users (ENTRY_SUBMITTED)
SSE broadcast on  project:RANAM:entries
Toast: "Entry submitted for review"

─── Day 1, 14:30 ──────────────────────────────────────────────────────
Accountant clicks bell → opens /accountant/entries/{id}
Reviews fact sheet + documents → clicks Approve
Confirm dialog: "Approve ... from ABC Set Decor Pvt Ltd for ₹59,000?"
  POST /entries/{id}/approve
  Status → APPROVED, reviewed_by_id=accountant.id, reviewed_at=now
Audit log: "Approved"
Notifications fired → cashier + EPs + producers (ENTRY_APPROVED)
SSE broadcast → cashier's table row badge updates live
Toast: "Entry approved"

─── Day 5, 10:00 ──────────────────────────────────────────────────────
Accountant filters APPROVED → opens entry → Release Payment
Confirm: "Release ₹59,000 to ABC Set Decor Pvt Ltd? This action is final."
  POST /entries/{id}/release-payment
  Status → PAYMENT_RELEASED, released_at=now
Audit log: "Payment released"
Notifications → cashier + EPs (ENTRY_PAYMENT_RELEASED)
Producer dashboard "Released Today" tile increments by ₹59,000

─── Day 7 ─────────────────────────────────────────────────────────────
Finance team queries PAYMENT_RELEASED entries → processes bank transfers
externally. No further status change inside Cine-Ledger.
```

---

## 13. Entries Router — Complete Endpoint Catalog

File: [backend/app/routers/entries.py](../backend/app/routers/entries.py).

| Method | Path | Allowed roles | Purpose |
|---|---|---|---|
| GET | `/entries` | Accountant, Producer, Admin | Global list. Filters: `status`, `project_id`, `date_from`, `date_to`, `released_date_from`. Returns paged rows + aggregates (`total_count`, `total_amount`, `total_gst`, `total_net_payable`). |
| GET | `/entries/stats` | Accountant, Producer, Admin | Aggregates by status (count + `net_payable`) and top 8 categories. |
| GET | `/projects/{project_id}/entries` | Any role with project access | Per-project list. Filters: `status`, `date_from`, `date_to`, `category`, `head_of_expense`, `sub_head_of_expense`, `budget_line_id`. Cashiers see only cashier-created entries. |
| GET | `/projects/{project_id}/entry-dates` | Any role with project access | Distinct list of dates that have entries — feeds the calendar/date strip. |
| POST | `/projects/{project_id}/entries` | Cashier | Create entry (status = PENDING). Auto-assigns `entry_number`. Triggers daily-sheet regeneration. |
| GET | `/entries/{entry_id}` | Any role with access | Fetch full entry with documents + audit logs. |
| PATCH | `/entries/{entry_id}` | Cashier (own, PENDING or FLAGGED) **or** Accountant (UNDER_REVIEW or FLAGGED) | Partial update. Triggers daily-sheet regeneration. |
| DELETE | `/entries/{entry_id}` | Cashier (own, **PENDING only**) | Soft delete (`deleted_at`). |
| POST | `/entries/{entry_id}/submit` | Cashier (own) | PENDING → UNDER_REVIEW. Sets `submitted_at`, clears `flag_note`. Notifies accountants. |
| POST | `/entries/{entry_id}/approve` | Accountant | PENDING or UNDER_REVIEW → APPROVED. Sets `reviewed_by_id`, `reviewed_at`. Backfills `submitted_at` if missing. Notifies cashier + EPs + producers. |
| POST | `/entries/{entry_id}/flag` | Accountant | Any → FLAGGED. Body `{ note }` becomes `flag_note`. Notifies cashier. |
| POST | `/entries/{entry_id}/release-payment` | Accountant | APPROVED → PAYMENT_RELEASED. Sets `released_at`. Notifies cashier + EPs (unless inside an unreleased payment batch). |
| POST | `/projects/{project_id}/payment-requisitions/stamp` | Cashier, Accountant | Body `{ entry_ids: string[] }`. Assigns next per-project PR number, advances counter, returns `{ payment_req_no, stamped_count }`. |
| POST | `/entries/{entry_id}/documents` | Cashier (own) | Multipart upload — `doc_type` ∈ {`bill_copy`, `aadhar_gst_copy`, `agreement_copy`}. Sets the corresponding boolean flag. |

Notes:

- All list endpoints support `page` and `limit` (max 500).
- Every state-change endpoint emits an audit log row.
- Every state-change endpoint broadcasts on `project:{project_id}:entries` SSE channel.
- All aggregators (`_batch_project_stats`, `/entries`, `/entries/stats`, `/projects/{id}/entries`, `/entry-dates`, and budget breakdown's `_paid_map`) are now single-sourced through `entry_math.entry_spend_amount_expr()` — the Plane A "all modes" helper. The matching cash-plane helper `cash_math.cash_spent_amount_expr()` filters to `payment_mode = CASH` and is used **only** by the Cash Ledger endpoints. See §21.3.
- `ProjectOut` from `/projects` / `/projects/{id}` now exposes the five Plane B fields (`gross_released`, `total_returned`, `net_advance`, `cash_spent`, `cash_in_hand`) alongside the existing `total_spent` and `entry_count`. See §6.1.

---

## 14. Payment Requisitions

Model: [backend/app/models/payment_batch.py](../backend/app/models/payment_batch.py).

### Why

In Indian film production, finance teams pay vendors in batches keyed by a Payment Requisition number. Cine-Ledger represents the requisition as a *stamp* on a group of entries — they get a shared `payment_req_no` so finance can extract a clean batch report.

### Endpoint

```
POST /projects/{project_id}/payment-requisitions/stamp
Body:   { "entry_ids": ["e1", "e2", "e3"] }
Resp:   { "payment_req_no": 5, "stamped_count": 3 }
```

### Counter semantics

- `Project.next_payment_req_no` starts at 1.
- Each successful stamp assigns the current value to all selected entries and increments by 1.
- Counter **never decreases**, even if a stamped batch is later released; PR numbers are stable for audit reporting.

### UI surfaces

- Cashier sheet **Next PR badge** displays the value of `next_payment_req_no`.
- Cashier sheet **Save all (N)** button stamps all unstamped entries on the active date/filter view.
- Sidebar (in-project) **Pending PR** link → list of stamped-but-not-yet-released entries.
- Sidebar (in-project) **PR Sheets** → `{base}/assets` — historical PR sheets per project.

### Release-vs-stamp interplay

An entry can be stamped (`payment_req_no` assigned) but not yet released. The accountant's "Release Payment" action will refuse to release an entry that belongs to an unreleased batch — the batch is released as a unit so the finance team's report stays consistent.

---

## 15. Notifications — How Roles Stay In Sync

Model: [backend/app/models/notification.py](../backend/app/models/notification.py).

### Types

| Type | Trigger | Default recipients |
|---|---|---|
| `ENTRY_SUBMITTED` | `POST /entries/{id}/submit` | All active accountants |
| `ENTRY_APPROVED` | `POST /entries/{id}/approve` | Entry creator + EPs of the project + all producers |
| `ENTRY_FLAGGED` | `POST /entries/{id}/flag` | Entry creator (the cashier) |
| `ENTRY_PAYMENT_RELEASED` | `POST /entries/{id}/release-payment` | Entry creator + EPs of the project |
| `USER_INVITED` | `POST /users/invite` | The invitee (email — not stored as in-app notification) |
| `FUNDS_RELEASED` | `POST /projects/{id}/fund-releases` (direction=RELEASE) or `POST /fund-requests/{id}/fulfill` | The recipient cashier |
| `FUNDS_RETURNED` | `POST /projects/{id}/fund-releases` (direction=RETURN) | The recipient cashier |
| `FUNDS_REQUESTED` | `POST /projects/{id}/fund-requests` (also reused for decline notifications, distinguished by message text) | All active accountants on the project |

### Endpoints

| Method | Path | Behavior |
|---|---|---|
| GET | `/notifications` | Latest 50 for current user, newest first. Returns `{ id, type, message, is_read, entry_id, created_at }`. |
| GET | `/notifications/unread-count` | `{ count: number }` — used to drive the bell badge. |
| PATCH | `/notifications/{notification_id}/read` | Marks one read. |
| PATCH | `/notifications/read-all` | Marks all of current user's notifications read. |

### UI

The header's `NotificationPanel` component:

- Bell icon with red badge showing unread count.
- Click → drawer/popover with the latest 50.
- Each row: type icon + message + relative timestamp.
- Click on a notification with `entry_id` → navigates to that entry's review page; marks read.

---

## 16. Audit Trail

Model: [backend/app/models/audit_log.py](../backend/app/models/audit_log.py).

### Fields

```python
class AuditLog(Base):
    id: str          # UUID
    entry_id: str    # FK entries.id, nullable (survives entry soft-delete)
    user_id: str     # FK users.id (actor)
    action: str      # human-readable
    created_at: datetime
```

### Recorded actions

| Action string | Emitted by |
|---|---|
| `"Entry created"` | `POST /projects/{id}/entries` |
| `"Entry updated"` | `PATCH /entries/{id}` |
| `"Entry deleted"` | `DELETE /entries/{id}` |
| `"Submitted for review"` | `POST /entries/{id}/submit` |
| `"Approved"` | `POST /entries/{id}/approve` (from UNDER_REVIEW) |
| `"Approved (from pending — accountant short-circuit)"` | `POST /entries/{id}/approve` (from PENDING) |
| `"Flagged: {note}"` | `POST /entries/{id}/flag` |
| `"Payment released"` | `POST /entries/{id}/release-payment` |
| `"Funds released: ₹X to {cashier_name}"` | `POST /projects/{id}/fund-releases` (direction=RELEASE) |
| `"Funds returned: ₹X from {cashier_name}"` | `POST /projects/{id}/fund-releases` (direction=RETURN) |
| `"Funds released: ₹X to {cashier_name} (request fulfilled)"` | `POST /fund-requests/{id}/fulfill` |
| `"Funds requested: ₹X"` | `POST /projects/{id}/fund-requests` |
| `"Funds request declined: ₹X"` | `POST /fund-requests/{id}/decline` |

Audit rows for cash-plane events carry both `fund_release_id` and `fund_request_id` as nullable FKs (see §21.2) — both are `ondelete=SET NULL` so the audit row outlives the underlying release/request, same pattern as `entry_id`.

### Component — [frontend/src/app/components/shared/AuditTrail.tsx](../frontend/src/app/components/shared/AuditTrail.tsx)

Vertical timeline rendered on the entry review screen:

```
[A]  Approved
     Admin · 2024-06-15 14:30
 │
[C]  Submitted for review
     Cashier · 2024-06-15 14:00
 │
[C]  Entry created
     Cashier · 2024-06-15 13:55
```

Each event = avatar circle with the actor's first initial + action text + actor name + formatted timestamp. Connector line between events.

Because `entry_id` FK is orphan-tolerant, deleting an entry doesn't erase its history — useful for forensic review.

---

## 17. Realtime, Caching, and the API Client

File: [frontend/src/app/lib/api.ts](../frontend/src/app/lib/api.ts).

### GET cache

- In-memory `Map<url, { data, expiresAt }>`.
- TTL: 30 seconds.
- Bypassed with `opts: { noCache: true }`.
- Cleared globally via `bustCache()` or prefix-targeted via `bustCachePath(prefix)`.

Every mutation (`post / patch / put / delete / upload`) calls `bustCache()` so the next GET re-fetches fresh data.

### Authorization

The wrapper reads the token from localStorage and sets `Authorization: Bearer <token>` on every request. 401 responses surface as `ApiError` with `status: 401`; pages that catch a 401 typically force a logout.

### Realtime via SSE

Channels are named `project:{project_id}:{topic}`. Active topics:

| Channel | Published by | Subscribed by |
|---|---|---|
| `project:{id}:entries` | every entry state-change endpoint | cashier sheet, accountant sheet, producer dashboard, Cash Ledger |
| `project:{id}:budget-lines` | budget-line CRUD | budget breakdown / movie budget editor |
| `project:{id}:estimated-budget` | daily-budget commits that shift cached given_total | shooting schedule estimated-budget panel |
| `project:{id}:funds` (Cash Ledger) | every fund-release / return / request / fulfil / decline | Cash Ledger pages (both cashier + accountant) |
| `project:{id}:taxonomy`, `project:{id}:locations` | taxonomy + locations PUT | their respective editors |

The frontend's `useProjectStream(projectId, channel, onEvent)` hook ([`hooks/useProjectStream.ts`](../frontend/src/app/hooks/useProjectStream.ts)) wraps EventSource with auto-reconnect + self-echo suppression + automatic `bustCachePath()` on dispatch. The Channel type union is `"budget-lines" | "entries" | "estimated-budget" | "funds"`.

Every state-change endpoint on the backend pushes a message after the DB commit so the broadcast and the persisted state are in sync.

### Document upload

```ts
const fd = new FormData();
fd.append("file", file);
fd.append("doc_type", "bill_copy");
await api.upload(`/entries/${entryId}/documents`, fd);
```

### File download

```ts
await api.download(`/entries/${entryId}/export`, "entry.pdf");
```

---

## 18. Master Button & Action Reference Tables

### 18.1 Admin

| Button label | Screen | File:line | Action | Endpoint | Roles |
|---|---|---|---|---|---|
| Invite User | Admin Console (Users tab header) | `AdminConsole.tsx:188` | Open Invite dialog | — | Admin |
| Send Invite | Invite dialog | `AdminConsole.tsx:386` | Create user + email invite | `POST /users/invite` | Admin |
| Cancel | Invite dialog | `AdminConsole.tsx:384` | Close dialog | — | Admin |
| Edit (pencil) | Users row | `AdminConsole.tsx:266` | Open Edit User dialog | — | Admin |
| Delete (trash) | Users row | `AdminConsole.tsx:273` | Confirm + delete user | `DELETE /users/{id}` | Admin |
| Active toggle | Users row | `AdminConsole.tsx:261` | Flip is_active | `PATCH /users/{id}` | Admin |
| Save Changes | Edit User dialog | `AdminConsole.tsx:438` | Persist user edits | `PATCH /users/{id}` | Admin |
| Cancel | Edit User dialog | `AdminConsole.tsx:436` | Close dialog | — | Admin |
| New Project | Admin Console (Projects tab header) | `AdminConsole.tsx:193` | Open Create Project dialog | — | Admin |
| Create Project | Create Project dialog | `AdminConsole.tsx:466` | Create project | `POST /projects` | Admin |
| Cancel | Create Project dialog | `AdminConsole.tsx:464` | Close dialog | — | Admin |
| Edit (pencil) | Projects row | `AdminConsole.tsx:331-338` | Open Edit Project dialog | — | Admin |
| Save Changes | Edit Project dialog | `AdminConsole.tsx:501-503` | Persist project edits | `PATCH /projects/{id}` | Admin |
| Cancel | Edit Project dialog | `AdminConsole.tsx:500` | Close dialog | — | Admin |
| Edit (Rename) | Templates row | `AdminTemplatesTab.tsx:122` | Open Edit template dialog | — | Admin |
| Save | Edit template dialog | `AdminTemplatesTab.tsx:158` | Rename template | `PATCH /movie-budget-templates/{id}` | Admin |
| Delete (trash) | Templates row | `AdminTemplatesTab.tsx:130` | Confirm + delete template | `DELETE /movie-budget-templates/{id}` | Admin |

### 18.2 Cashier

| Button label | Screen | File:line | Action | Endpoint | Roles |
|---|---|---|---|---|---|
| (FY tile) | Project picker | `CashierProjectPicker.tsx` | Filter projects to that FY | — | Cashier |
| (Project card) | Project picker | `CashierProjectPicker.tsx` | Enter project | — | Cashier |
| Log Entry | Expense sheet header | `CashierExpenseSheet.tsx:134-142` | Open AddEntryDrawer (new) | — | Cashier |
| Save all (N) | Expense sheet | `CashierExpenseSheet.tsx:154-163` | Bundle unstamped entries as PR | `POST /projects/{id}/payment-requisitions/stamp` | Cashier (also Accountant) |
| Form / Spreadsheet toggle | Expense sheet | `CashierExpenseSheet.tsx:184-203` | Switch entry mode | — | Cashier |
| Edit (pencil, row hover) | Expense sheet row | `CashierExpenseSheet.tsx` | Open AddEntryDrawer (edit) | — | Cashier (own) |
| Delete (trash, row hover) | Expense sheet row | `CashierExpenseSheet.tsx` | Soft-delete entry | `DELETE /entries/{id}` | Cashier (own, PENDING only) |
| Save | AddEntryDrawer | `AddEntryDrawer.tsx` | Create / update entry | `POST /projects/{id}/entries` or `PATCH /entries/{id}` | Cashier |
| Save & Submit | AddEntryDrawer | `AddEntryDrawer.tsx` | Save then submit | `PATCH /entries/{id}` → `POST /entries/{id}/submit` | Cashier |
| Cancel | AddEntryDrawer | `AddEntryDrawer.tsx` | Discard changes | — | Cashier |
| Cash Ledger (sidebar) | CASH group | `Sidebar.tsx` | Open Cash Ledger page | — | Cashier (own) |
| Request Funds | Cash Ledger page | `CashLedger.tsx` | Open request dialog | — | Cashier |
| Send Request | Request dialog | `CashLedgerRequestDialog.tsx` | Submit fund request | `POST /projects/{id}/fund-requests` | Cashier |

### 18.3 Accountant

| Button label | Screen | File:line | Action | Endpoint | Roles |
|---|---|---|---|---|---|
| (Project card) | Project picker | `AccountantProjectDashboard.tsx` | Enter project | — | Accountant |
| Flag (row) | Project sheet | `AccountantProjectSheet.tsx:73-82` | Open flag dialog | — | Accountant |
| Flag (review screen) | Entry review | `AccountantEntryReview.tsx:230-249` | Confirm + flag | `POST /entries/{id}/flag` | Accountant |
| Approve | Entry review | `AccountantEntryReview.tsx:230-249` | Confirm + approve | `POST /entries/{id}/approve` | Accountant |
| Release Payment | Entry review (APPROVED) | `AccountantEntryReview.tsx:230-249` | Confirm + release | `POST /entries/{id}/release-payment` | Accountant |
| Save all (N) | Project sheet | `AccountantProjectSheet.tsx` | Stamp PR | `POST /projects/{id}/payment-requisitions/stamp` | Accountant (also Cashier) |
| Edit (row) | Project sheet (UNDER_REVIEW/FLAGGED) | `AccountantProjectSheet.tsx` | Open AddEntryDrawer (edit) | `PATCH /entries/{id}` | Accountant |
| Cash Ledger (sidebar) | CASH group | `Sidebar.tsx` | Open Cash Ledger page | — | Accountant |
| Cashier select | Cash Ledger header | `CashLedger.tsx` | Switch which cashier's ledger is shown | — | Accountant |
| All-cashiers strip tile | Cash Ledger | `CashLedger.tsx` | Click any tile to jump to that cashier's ledger | — | Accountant |
| Release Funds | Cash Ledger | `CashLedger.tsx` | Open release dialog | — | Accountant |
| Release Funds (submit) | Release dialog (direction=Release) | `CashLedgerReleaseDialog.tsx` | Record cash given to cashier | `POST /projects/{id}/fund-releases` | Accountant |
| Record Return (submit) | Release dialog (direction=Return) | `CashLedgerReleaseDialog.tsx` | Record cash returned by cashier | `POST /projects/{id}/fund-releases` | Accountant |
| Fulfil (on a fund request) | Fund requests list | `CashLedger.tsx` | Create the matching release in one transaction | `POST /fund-requests/{id}/fulfill` | Accountant |
| Decline (on a fund request) | Fund requests list | `CashLedger.tsx` | Reject the cashier's request | `POST /fund-requests/{id}/decline` | Accountant |

### 18.4 Producer (mostly read-only)

| Button label / element | Screen | Action |
|---|---|---|
| Sort: Burn / Spent / Budget / Name | Productions table | Re-sort the table |
| Date picker | Daily Activity panel | Pick a past date; refetches department breakdown |
| View full day sheet | Daily Activity panel | Navigate to `/producer/daily/{date}` |
| Sheet icon (row hover) | Productions table | Jump to today's daily sheet for that project |
| Chevron (row hover) | Productions table | Drill into project landing |
| Released to Cashiers / Cash in Hand tiles | Dashboard "Cash position" sub-section | Portfolio-wide Plane B aggregates (read-only) — §8.1b |

### 18.5 Executive Producer

| Button label / element | Screen | Action |
|---|---|---|
| Project dropdown | EP Expense Sheet header | Switch project filter |
| DateStripNav | EP Expense Sheet header | Page through dates |
| Category filter | EP Expense Sheet header | Filter rows by category |
| Cash Ledger (link) | EP Expense Sheet header | Open read-only Cash Ledger at `/ep/projects/{id}/cash-ledger` |

---

## 19. Glossary

- **PR** — Payment Requisition. A grouping number that finance uses to pay a batch of approved entries together.
- **FY** — Financial Year. India's FY runs April 1 to March 31. Cashier and Accountant landings group projects by FY.
- **KPI** — Key Performance Indicator. The big numbered tiles on the producer dashboard.
- **SSE** — Server-Sent Events. Browser-friendly one-way realtime channel from server to client.
- **JWT** — JSON Web Token. The signed token Cine-Ledger stores in localStorage and sends as `Authorization: Bearer <token>`.
- **GST** — Goods and Services Tax. India's value-added consumption tax.
- **CGST / SGST / IGST** — Central GST, State GST, Integrated (inter-state) GST. For intra-state invoices, CGST + SGST split the rate; for inter-state, IGST carries the full rate.
- **TDS** — Tax Deducted at Source. Withholding tax the payer deducts from the payee.
- **PAN** — Permanent Account Number. India's tax ID for individuals and entities.
- **IFSC** — Indian Financial System Code. The 11-character code identifying a bank branch for transfers.
- **UPI** — Unified Payments Interface. India's instant bank-to-bank payment rail.
- **Net Payable** — `amount_to_be_paid + gst_amount − tds_amount`. The figure highlighted in Column K on the entry review screen — what the finance team actually transfers.
- **EP** — Executive Producer.
- **Plane A (Budget plane)** — what the film has consumed. Reduced only by `Entry` rows, every payment mode. See §21.1.
- **Plane B (Cash plane)** — where the cashier's physical rupees are sitting. Tracks `FundRelease` rows + CASH-mode entries only.
- **Float** — slang for the cashier's `cash_in_hand` — the cash they've been given to spend that hasn't been spent (in cash) yet.
- **FundRelease** — a row recording a single cash movement between HO (accountant) and a cashier. Has `direction = RELEASE` (HO→Cashier) or `RETURN` (Cashier→HO). Immutable.
- **FundRequest** — a cashier's pending ask for a top-up. Accountants fulfil (creating a linked FundRelease) or decline.
- **gross_released** — Σ FundRelease where direction = RELEASE for the scope.
- **total_returned** — Σ FundRelease where direction = RETURN.
- **net_advance** — `gross_released − total_returned`. The cashier's net cash advance from HO.
- **cash_spent** — Σ `net_payable` over **CASH-mode entries only**. Distinct from `total_spent` (budget plane).
- **cash_in_hand** — `net_advance − cash_spent`. The cashier's current float. The figure on the Cash Ledger summary card and the producer's Cash position tile.

---

## 20. Verification

How to confirm this document matches the live system end to end:

### 20.1 Spot-check citations (5 minutes)

Pick five `file:line` references at random and open them. Confirm the content of the reference matches what this doc claims. Easy candidates:

- `Login.tsx:136` — Sign-in button label
- `AdminConsole.tsx:188` — Invite User button
- `AdminConsole.tsx:466` — Create Project button
- `ProducerDashboard.tsx:235-340` — KPI card region
- `entry.py:11-16` — `EntryStatus` enum

### 20.2 Run the app locally

```powershell
# backend
cd backend
uvicorn app.main:app --reload   # http://localhost:8000

# frontend (new terminal)
cd frontend
npm run dev                     # http://localhost:3000
```

`next.config.ts` rewrites proxy `/api/*` to `localhost:8000`.

### 20.3 Walk every role

Using the seeded users (or create them via the admin console once a single admin exists), log in as each:

1. **Admin** — Confirm three tabs (Users / Projects / Budget Templates), every button in §5 renders.
2. **Producer** — Confirm 4 KPI cards, entry pipeline strip, productions table sort buttons, daily activity panel — §8.
3. **Executive Producer** — Confirm read-only PR sheet on `/ep` with project dropdown — §9.
4. **Cashier** — Confirm FY picker → project grid → expense sheet → Log Entry → Save & Submit lifecycle — §10.
5. **Accountant** — Confirm same FY → project grid → sheet with Flag dialog → Entry review with Flag / Approve / Release Payment — §11.

### 20.4 End-to-end ticket trace

Use the worked example in §12.6 verbatim:

1. As cashier, log an entry on any project → Save & Submit.
2. As accountant, open the entry from the bell notification → Approve.
3. As accountant, click Release Payment.
4. As producer, refresh the dashboard — "Released Today" should reflect the new release.
5. Open the entry review screen → confirm the Audit Trail shows three actions in §16's exact wording.

### 20.5 Notifications

Open two browser windows: one as cashier, one as accountant. Submit an entry from the cashier window — verify the accountant's bell badge increments within a couple of seconds (SSE + `unread-count` polling on the header).

### 20.6 Cash Ledger walk

1. As accountant, open a project → Cash Ledger → **Release Funds** ₹1,00,000 to a cashier (mode = Cash).
2. As that cashier, open Cash Ledger → confirm "Released ₹1,00,000" and "Cash in Hand ₹1,00,000" tiles. Verify the **producer dashboard's "Released to Cashiers" tile** also moved by the same amount but **"Total Spent" did not move**.
3. As cashier, log a ₹40,000 entry with `payment_mode = cash` → Cash in Hand drops to ₹60,000.
4. As cashier, log a ₹50,000 entry with `payment_mode = bank_transfer` → **Cash in Hand stays at ₹60,000**, but the project's "Spent" tile goes up by ₹50,000. The non-cash row appears in the passbook greyed/italic with "Non-cash" badge and a `—` in the Out column.
5. As accountant, click **Record Return** in the dialog → record ₹20,000 returned. The "Returned" tile appears (it was hidden when 0), Cash in Hand drops to ₹40,000, **budget figures unchanged**.
6. Attempt `DELETE /api/v1/fund-releases/{id}` via curl → expect **404 (endpoint removed by design)**. Corrections happen via Return only.
7. As Cashier A, hit `GET /api/v1/projects/{id}/cash-ledger?cashier_id=<Cashier-B-ID>` → expect **403 "Cashier can only read their own ledger"**.

End-to-end script (no UI): `cd backend && python scripts/verify_cash_ledger_invariant.py` — should print `ALL ASSERTIONS PASSED — invariant holds.`

---

## 21. The Cash Ledger — Cashier↔Accountant Float Tracking

> **The feature this section describes was added after the original 1.0 doc.** It introduces a separate "cash plane" alongside the existing budget plane, so a cashier's physical float (the rupees in their hand) is tracked distinctly from the movie's budget consumption.

### 21.1 The two-plane model

Money in Cine-Ledger now lives in **two separate planes that must never be summed together**.

```
┌─ Plane A — Budget ────────────────────────────────┐    ┌─ Plane B — Cash position ─────────────────────────┐
│                                                   │    │                                                   │
│  budget_spent     = Σ net_payable over every      │    │  gross_released = Σ FundRelease (RELEASE rows)    │
│                     non-deleted entry,            │    │  total_returned = Σ FundRelease (RETURN rows)     │
│                     ANY payment_mode              │    │  net_advance    = gross_released − total_returned │
│  budget_remaining = budget_total − budget_spent   │    │  cash_spent     = Σ net_payable over CASH-mode    │
│                                                   │    │                   entries ONLY                    │
│  ↑ what the producer's "Spent" tile shows         │    │  cash_in_hand   = net_advance − cash_spent        │
│  ↑ what Budget Breakdown's "Paid" column shows    │    │                                                   │
│                                                   │    │  ↑ what the Cash Ledger summary cards show        │
└───────────────────────────────────────────────────┘    └───────────────────────────────────────────────────┘
                                                           
                       The two planes meet ONLY here:
                       a release/return never reduces budget;
                       a non-cash entry never reduces cash_in_hand.
```

`net_payable` = `amount_to_be_paid + gst_amount − tds_amount`. Same number on both sides — TDS is withheld, not handed over.

**Why the split:** a film cashier holds physical cash. They might pay a vendor in cash (₹40k props), or HO might wire the next vendor directly by bank transfer (₹50k camera rental). Both are *budget consumption*, but only the cash payment came out of the cashier's pocket. If the bank transfer were deducted from float, the cashier would look broke when they still have all the cash they were given.

**The load-bearing worked example:**

```
Day 0  | Accountant releases ₹1,00,000 cash to cashier Ravi.
        budget_spent = ₹0          cash_in_hand = ₹1,00,000
Day 1  | Ravi logs ₹40,000 props, payment_mode = CASH.
        budget_spent = ₹40,000     cash_in_hand = ₹60,000
Day 2  | Ravi logs ₹50,000 camera, payment_mode = BANK_TRANSFER.
        budget_spent = ₹90,000     cash_in_hand = ₹60,000  ← stays, NOT ₹10,000
Day 5  | Ravi returns ₹20,000 unspent.
        budget_spent = ₹90,000     net_advance = ₹80,000   cash_in_hand = ₹40,000
```

This sequence is asserted in [`tests/test_cash_ledger_invariant.py::test_bank_transfer_does_not_drain_float`](../backend/tests/test_cash_ledger_invariant.py).

> **v4 Phase 4 footnote — advance-PR exception (issue-based budget model).**
> The two-plane invariant above describes *vendor entries* and *FundRelease cash movements*. The v4 redesign adds a third path: **ADVANCE-type Payment Requisitions** (see §22). When an ADVANCE PR is approved and the Accountant manually logs the released cash as an Entry, that Entry reduces the budget the *first* time only — subsequent department-wise reconciliation entries flagged `is_advance_breakdown=true` return 0 from both `entry_math.entry_spend_amount_expr()` and `cash_math.cash_spent_amount_expr()` so they never double-count. The expression in [`backend/app/services/entry_math.py`](../backend/app/services/entry_math.py) now reads `CASE WHEN is_advance_breakdown THEN 0 ELSE net_payable END`, and the Cash Ledger invariant test still passes unchanged because breakdown rows are excluded from both planes by construction. End-to-end check: [`backend/scripts/verify_advance_budget_model.py`](../backend/scripts/verify_advance_budget_model.py).

### 21.2 Data model

#### [`FundRelease`](../backend/app/models/fund_release.py)

Records every cash movement between HO (accountant) and a cashier on a project. Both directions live in the same table.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `project_id` | FK projects CASCADE | |
| `cashier_id` | FK users | the recipient cashier |
| `released_by_id` | FK users | the accountant who released |
| `amount` | Numeric(18,2) | `> 0` (CHECK constraint) |
| `direction` | enum `FundDirection` | `RELEASE` (HO→Cashier) or `RETURN` (Cashier→HO). DB stores Python NAMES per project convention. |
| `mode` | `PaymentMode` (reused) | CASH / BANK_TRANSFER / CHEQUE / UPI |
| `reference_no` | str nullable | cheque #, UTR, UPI ref |
| `note` | text nullable | |
| `release_date` | Date | defaults to today |
| `fund_request_id` | FK fund_requests SET NULL | links to the FundRequest this release fulfilled (if any) |
| `created_at` | datetime | drives stable same-date ordering — see §21.5 |
| `deleted_at` | datetime nullable | retained for the (now-removed) DELETE endpoint's historical rows |

**Immutable by design**: there is no PATCH or DELETE endpoint. Corrections happen by adding a new row with `direction = RETURN`. The audit trail stays honest.

#### [`FundRequest`](../backend/app/models/fund_request.py)

The cashier's "ask" for more float — sits at `PENDING` until an accountant fulfils it (creates a linked `FundRelease`) or declines it.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `project_id` | FK projects CASCADE | |
| `cashier_id` | FK users | |
| `amount_requested` | Numeric(18,2) | `> 0` |
| `note` | text nullable | |
| `status` | enum | `PENDING` / `FULFILLED` / `DECLINED` |
| `decided_by_id` | FK users nullable | accountant who fulfilled/declined |
| `decided_at` | datetime nullable | |
| `created_at` | datetime | |

#### Audit & notification linkage

`audit_logs` and `notifications` each gained two nullable FK columns (`fund_release_id`, `fund_request_id`, both `ondelete=SET NULL`) so events on the cash plane carry the same audit-trail and bell-notification semantics as entry events. Migration: [`alembic/versions/0019_fund_ledger.py`](../backend/alembic/versions/0019_fund_ledger.py) — one consolidated revision.

### 21.3 The spend-math helpers

Two helpers, two planes:

| Helper | File | Returns | Used by |
|---|---|---|---|
| `entry_spend_amount_expr()` / `entry_spend_amount(entry)` | [`backend/app/services/entry_math.py`](../backend/app/services/entry_math.py) | `Entry.amount_to_be_paid + gst_amount − tds_amount` — ALL modes | every budget aggregator: `_batch_project_stats`, `/entries`, `/entries/stats`, `/projects/{id}/entries`, `/entry-dates`, `_paid_map` in budget breakdown |
| `cash_spent_amount_expr()` / `cash_spent_amount(entry)` | [`backend/app/services/cash_math.py`](../backend/app/services/cash_math.py) | Same formula but **`CASE WHEN payment_mode = CASH THEN ... ELSE 0`** — CASH only | every cash-plane aggregator: `_batch_project_stats.cash_spent`, `/cash-ledger`, `/cash-position-by-cashier` |

The split was added in the v2 correction; before that, a single helper drove both planes and any non-cash entry silently drained the float.

### 21.4 Endpoints — every Cash Ledger API

All routes live in [`backend/app/routers/fund_ledger.py`](../backend/app/routers/fund_ledger.py). The `funds` SSE channel fans out events on every state change.

| Method | Path | Allowed roles | Purpose |
|---|---|---|---|
| GET  | `/projects/{id}/cashiers` | any with project access | Returns `[{id, name}]` of cashiers assigned to the project. Feeds the accountant's cashier dropdown. |
| POST | `/projects/{id}/fund-releases` | ACCOUNTANT, ADMIN | Create a release (or a return — same endpoint, `direction` discriminates). Validates the cashier is assigned to the project. Audit + notification + SSE on `funds` channel. |
| GET  | `/projects/{id}/fund-releases` | any with project access | List releases (filterable by `cashier_id`, date range). **Cashier passing a mismatched `cashier_id` → 403.** |
| GET  | `/projects/{id}/cash-ledger` | any with project access | The merged passbook (releases + entries + returns) with summary totals. **Cashier self-only — mismatched `cashier_id` → 403.** Sort: `(date, created_at, id)` for deterministic same-date ordering. Quantized to paisa (`Decimal.quantize("0.01")`). |
| GET  | `/projects/{id}/cash-position-by-cashier` | any with project access | One row per cashier on the project with all five Plane B figures. Powers the "All cashiers" strip. Cashier self-only. |
| POST | `/projects/{id}/fund-requests` | CASHIER | Cashier asks for a top-up. Notifies all project accountants. |
| GET  | `/projects/{id}/fund-requests` | any with project access | List requests, filterable by status / cashier. Cashier self-only. |
| POST | `/fund-requests/{id}/fulfill` | ACCOUNTANT, ADMIN | Single-transaction: create a matching `FundRelease`, set `request.status = FULFILLED`, link them. |
| POST | `/fund-requests/{id}/decline` | ACCOUNTANT, ADMIN | Mark request `DECLINED`; cashier notified. |

**Endpoints deliberately absent**: PATCH and DELETE on `/fund-releases/{id}`. Releases are immutable; the only correction path is a new `RETURN` row.

### 21.5 The Cash Ledger page — every element

[`frontend/src/app/pages/shared/CashLedger.tsx`](../frontend/src/app/pages/shared/CashLedger.tsx) is the shared component used by three role-specific route wrappers:

- [`/cashier/projects/[projectId]/cash-ledger/page.tsx`](../frontend/src/app/cashier/projects/[projectId]/cash-ledger/page.tsx) — `role="cashier"`
- [`/accountant/projects/[projectId]/cash-ledger/page.tsx`](../frontend/src/app/accountant/projects/[projectId]/cash-ledger/page.tsx) — `role="accountant"`
- [`/ep/projects/[projectId]/cash-ledger/page.tsx`](../frontend/src/app/ep/projects/[projectId]/cash-ledger/page.tsx) — `role="executive_producer"`, `readOnly`

#### Header
Project workspace header (`ProjectWorkspaceHeader`) + cashier dropdown (accountant / producer / EP only — cashier is forced to self).

#### Summary cards (two clusters, visually distinct)

**Cash position cluster (Plane B):**
- **Released** — `gross_released`, INR formatted
- **Returned** — `total_returned`. Only renders when `> 0` (collapses the grid from 3-col → 2-col cleanly)
- **Cash in Hand** — `cash_in_hand`, emphasized larger + tone-colored (green/warning/danger by amount)
- Caption below: *"spent in cash: ₹X of ₹Y net advance"* when `cash_spent > 0`

**Budget context cluster (Plane A):**
- **Budget Total** — `project.budget_total`
- **Project Spent** — `project.total_spent` (budget plane)
- **Budget Remaining** — derived, red if negative

Italicized caption beneath both clusters explains the planes are separate.

#### All-cashiers strip (accountant view only)
Renders **only when there's more than one cashier** on the project. Each cashier gets a small clickable card showing their `cash_in_hand` and `net_advance`. Clicking switches the dropdown. **Negative `cash_in_hand` is flagged with a red border + red "Negative" badge** — a single cashier's overdraft is never hidden by another's surplus.

#### Passbook table

Columns: Date / Type / Particulars / In / Out / Balance / Ref / Sort-toggle.

| Row kind | Type badge | Out column | Balance impact |
|---|---|---|---|
| `release` | green "Release" | — | +amount |
| `return` | amber "Return" | shows amount in Out | −amount |
| `spend` (CASH) | grey "Spend" | shows net_payable | −net_payable |
| `spend_noncash` (BANK_TRANSFER/CHEQUE/UPI) | muted italic "Non-cash" | `—` (em-dash) | **none — balance carries** |

Non-cash spend rows are dimmed (opacity 60%) with italic particulars and the appended tag: *"· Paid by bank transfer — not from float"*. They're visible so the cashier sees every transaction they handled, but the balance math correctly ignores them.

Same-date events are ordered by `created_at` server-side, then by id. The client's sort-toggle reverses display order without changing the underlying sequence.

#### Action buttons

| Button | Visible to | Endpoint |
|---|---|---|
| **Release Funds** | Accountant (when ≥1 cashier on project) | opens dialog (§21.6) |
| **Request Funds** | Cashier (own ledger) | opens dialog (§21.7) |
| (none) | Producer / EP — read-only | |

### 21.6 Release Funds dialog

[`pages/shared/CashLedgerReleaseDialog.tsx`](../frontend/src/app/pages/shared/CashLedgerReleaseDialog.tsx).

Fields:
- **Direction** — radio: `Release (HO → Cashier)` / `Return (Cashier → HO)`. The dialog title flips between *"Release Funds to Cashier"* and *"Record Float Return"*.
- **Cashier** — select (defaults to the currently-viewed cashier).
- **Amount** — `> 0`, validated.
- **Date** — defaults to today.
- **Payment Mode** — reuses `PaymentMode` enum (Cash / Bank Transfer / Cheque / UPI).
- **Reference (cheque / UTR / UPI)** — optional.
- **Note** — optional textarea.

Live preview banner above the footer: *"After this release, the cashier's float will be **₹X**"* — flips red if the operation would push `cash_in_hand` negative (informational only; the save isn't blocked).

Submit → `POST /projects/{id}/fund-releases`. Toast: *"Funds released"* (or *"Return recorded"* for the RETURN direction).

### 21.7 Request Funds dialog

[`pages/shared/CashLedgerRequestDialog.tsx`](../frontend/src/app/pages/shared/CashLedgerRequestDialog.tsx).

Two fields: **Amount** (`> 0`) and **Note** (optional). On submit → `POST /projects/{id}/fund-requests`. All active accountants on the project receive a `FUNDS_REQUESTED` notification. The accountant fulfils via the `/fulfill` endpoint, which creates the matching `FundRelease` and links them in a single transaction (so a `FUNDS_RELEASED` notification fires for the cashier).

### 21.8 SSE channel — `project:{id}:funds`

New realtime channel registered in [`backend/app/routers/realtime.py`](../backend/app/routers/realtime.py). Every fund-release POST, return record, request POST, fulfil, decline, and (the now-removed) delete pushes a payload on this channel. The Cash Ledger page subscribes to BOTH `funds` and `entries` so a release in one tab or a new entry in another refreshes the passbook live.

Frontend channel union updated in [`hooks/useProjectStream.ts`](../frontend/src/app/hooks/useProjectStream.ts): `"budget-lines" | "entries" | "estimated-budget" | "funds"`.

### 21.9 Notifications added

Three new values in `NotificationType` ([`backend/app/models/notification.py`](../backend/app/models/notification.py)):

| Type | Triggered by | Recipients |
|---|---|---|
| `FUNDS_RELEASED` | accountant creates a `FundRelease` with `direction=RELEASE` (or fulfils a request) | the recipient cashier |
| `FUNDS_RETURNED` | accountant creates a `FundRelease` with `direction=RETURN` | the recipient cashier |
| `FUNDS_REQUESTED` | cashier submits a `FundRequest` (also reused for accountant declines, distinguished by message text) | all active accountants on the project |

### 21.10 Audit-trail entries added

[`backend/app/models/audit_log.py`](../backend/app/models/audit_log.py) — same `AuditLog` table, with the new nullable FK columns described in §21.2.

| Trigger | Action string |
|---|---|
| Release created (RELEASE) | `"Funds released: ₹X to {cashier_name}"` |
| Release created (RETURN) | `"Funds returned: ₹X from {cashier_name}"` |
| Release fulfilling a request | `"Funds released: ₹X to {cashier_name} (request fulfilled)"` |
| Request created | `"Funds requested: ₹X"` |
| Request declined | `"Funds request declined: ₹X"` |

### 21.11 Verification

Two artifacts:

**Standalone script** — [`backend/scripts/verify_cash_ledger_invariant.py`](../backend/scripts/verify_cash_ledger_invariant.py)

```powershell
cd backend
python scripts/verify_cash_ledger_invariant.py
```

Walks the §21.1 worked example end-to-end against the real Postgres dev DB, rolling back at the end. Asserts five scenarios in sequence — release does nothing to budget, cash spend drains float, **bank-transfer entry leaves float untouched (the load-bearing test)**, no double count, return reduces `net_advance` without touching budget. Prints `ALL ASSERTIONS PASSED — invariant holds.` on success.

**Pytest** — [`backend/tests/test_cash_ledger_invariant.py`](../backend/tests/test_cash_ledger_invariant.py)

Five test functions, one per scenario:
- `test_release_does_not_touch_budget`
- `test_cash_entry_drains_only_float_not_budget_twice`
- **`test_bank_transfer_does_not_drain_float`** — the v2 fix's load-bearing assertion
- `test_no_double_count`
- `test_return_reduces_net_advance_not_budget`

Run after `pip install pytest pytest-asyncio`, then `cd backend && pytest tests/ -v`.

### 21.12 Why the v2 patch happened — the bug that prompted it

A reader who builds Cine-Ledger today gets the corrected behavior. For historical context: the original implementation (v1) used a single `entry_spend_amount` helper for both planes. Every entry — including bank transfers — drained the cashier's float. A cashier given ₹1L who paid ₹40k cash + ₹50k by bank transfer would see Cash in Hand ₹10k, even though their pocket actually held ₹60k. The v2 patch split the helper into `entry_math` (budget, all modes) and `cash_math` (cash plane, CASH only), and these two helpers are *not* allowed to converge — they describe different physical things. See §21.3.


## 22. Payment Requisitions — Approval Chain (v4)

> **The feature this section describes was added by the v4 redesign.** It turns the Payment Requisition from a stamped integer (`Entry.payment_req_no`) into a first-class object with a 7-step approval chain, return-with-reason, immutable-once-paid semantics, and an Excel-faithful PR sheet export. See [`CLAUDE_CODE_PROMPT_v4_pr_pipeline_redesign.md`](../CLAUDE_CODE_PROMPT_v4_pr_pipeline_redesign.md) for the original brief.

### 22.1 The 7-step chain

The signature flow on the production house's paper PR sheet, encoded once in [`backend/app/services/pr_chain.py`](../backend/app/services/pr_chain.py):

```
step 0  Accountant          per-project   preparer; auto-APPROVED on raise
step 1  Audit               company-wide  authorising signatory
step 2  Executive Producer  per-project   project oversight
step 3  Account's Team      per-project   HO finance verifier
step 4  Finance Controller  company-wide  1st approval
step 5  CEO                 company-wide  2nd approval
step 6  Producer            company-wide  final approval (Chairman slot)
```

The chain is hardcoded (decision **D4**). Per-project templates are a future enhancement. **Per-project roles** need a `ProjectAssignment` row; **company-wide roles** see every project (decision **D2**).

### 22.2 PR lifecycle

```
DRAFT  ─ /raise ─►  IN_APPROVAL ──────► APPROVED ── /mark-paid ──► PAID  (terminal; line items locked)
                       │   ▲                                            
                       │   │ /raise (re-raise)                          
              /return  │   │                                            
                       ▼   │                                            
                    RETURNED                                            
```

Five states — each named for what the *PR* is doing, not what the *current step* is doing.

### 22.3 Two PR types share the chain

| Type | `pr_type` | Total derives from | Line items? | Budget effect |
|---|---|---|---|---|
| Vendor payment | `VENDOR_PAYMENT` | Σ `net_payable` of attached Entries | Yes (1+) | Each line-item Entry reduces the budget (the existing Plane A flow) |
| Daily advance | `ADVANCE` | `PaymentRequisition.advance_amount` | No | The Accountant manually logs the released cash as a normal Entry — that Entry reduces the budget. Subsequent department-wise reconciliation Entries flagged `is_advance_breakdown=true` do NOT (see §21.1 footnote) |

### 22.4 Data model

#### [`PaymentRequisition`](../backend/app/models/payment_requisition.py)

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `project_id` | FK projects CASCADE | |
| `pr_no` | Integer | Per-project counter, sourced from `Project.next_payment_req_no` under row lock |
| `pr_type` | enum `PRType` | `VENDOR_PAYMENT` / `ADVANCE` |
| `prepared_by_id` | FK users | the preparing Accountant |
| `status` | enum `PRStatus` | `DRAFT` / `IN_APPROVAL` / `APPROVED` / `PAID` / `RETURNED` |
| `advance_holder_id` | FK users nullable | ADVANCE only — defaults to preparer |
| `advance_amount` | Numeric(18,2) nullable | ADVANCE only — the authorized rupee figure |
| `title`, `note` | strings | preparer's free-text |
| `raised_at`, `approved_at`, `paid_at` | datetime nullable | lifecycle timestamps |
| `paid_by_id` | FK users nullable | the Account's Team user who marked paid |
| `deleted_at` | datetime nullable | soft-delete (PR history is system-of-record) |

Unique `(project_id, pr_no)`. Indexed on `(project_id, status)` for the inbox queue.

#### [`PRApprovalStep`](../backend/app/models/pr_approval_step.py)

One row per chain step. After `/raise` there are exactly 7 rows per PR with `step_order` 0..6.

| Column | Type | Notes |
|---|---|---|
| `id` | UUID PK | |
| `pr_id` | FK payment_requisitions CASCADE | |
| `step_order` | Integer | 0..6 |
| `role` | enum `Role` | matches `PR_CHAIN[step_order]` |
| `status` | enum `PRStepStatus` | `PENDING` / `APPROVED` / `RETURNED` |
| `approver_id` | FK users nullable | filled when the step is decided |
| `decided_at` | datetime nullable | |
| `note` | text nullable | optional approver note; required for RETURN (becomes the reason) |

Unique `(pr_id, step_order)`. Two indexes: `(role, status)` powers the cross-project queue for company-wide roles; `(pr_id, status, step_order)` powers the per-PR `current_step` lookup.

#### Linkage columns added on existing tables

- `entries.payment_req_id` — nullable FK to `payment_requisitions.id` ON DELETE SET NULL. When set, the Entry is a line item of an active PR; **immutable** once `pr.status = PAID` (§22.9).
- `entries.is_advance_breakdown` — bool, default false. TRUE flags a department-wise reconciliation row of a prior ADVANCE PR (§21.1 footnote).
- `entries.advance_pr_id` — optional FK linking a breakdown entry to its parent ADVANCE PR (UX/reporting; budget math doesn't read it).
- `audit_logs.pr_id` — nullable FK so every PR state change has a durable audit row.
- `notifications.pr_id` — nullable FK so PR_* notifications can deep-link to `/{role}/pr/{id}` (§22.7).

Migrations: [`0021_payment_requisitions.py`](../backend/alembic/versions/0021_payment_requisitions.py) creates the PR tables + linkage; [`0022_advance_pr_breakdown.py`](../backend/alembic/versions/0022_advance_pr_breakdown.py) adds the advance-PR columns.

### 22.5 API surface

[`backend/app/routers/payment_requisitions.py`](../backend/app/routers/payment_requisitions.py).

| Method | Path | Roles | Purpose |
|---|---|---|---|
| POST | `/projects/{id}/payment-requisitions` | Accountant | Create DRAFT (optionally pre-attach entry IDs for VENDOR; supply `advance_amount` for ADVANCE) |
| PATCH | `/payment-requisitions/{id}` | Preparer, DRAFT/RETURNED only | Edit title / note |
| POST | `/payment-requisitions/{id}/line-items` | Preparer, DRAFT/RETURNED only | Attach entries |
| DELETE | `/payment-requisitions/{id}/line-items/{entry_id}` | Preparer | Detach |
| POST | `/payment-requisitions/{id}/raise` | Preparer | DRAFT→IN_APPROVAL (first raise creates the chain; RETURNED→IN_APPROVAL resets steps in place) |
| POST | `/payment-requisitions/{id}/approve` | Current-step role only | Advance the chain. Last step → PR APPROVED |
| POST | `/payment-requisitions/{id}/return` | Current-step role only | PR → RETURNED. `note` (reason) required + non-blank |
| POST | `/payment-requisitions/{id}/mark-paid` | Account's Team / Admin, APPROVED only | PR → PAID. Line items immutable from this point |
| GET | `/payment-requisitions/{id}` | Any with project access | Full detail + steps + line items |
| GET | `/projects/{id}/payment-requisitions/queue` | Any with project access | Per-project queue, filterable by `status` / `awaiting_role` / `pr_type` |
| GET | `/payment-requisitions/inbox/me` | Any chain role | Role-aware "what's awaiting me" (§22.6) |
| GET | `/payment-requisitions/inbox/me/count` | Any chain role | Lightweight count for the sidebar badge |
| GET | `/payment-requisitions/{id}/export` | Any with project access (non-DRAFT) | XLSX download — Excel-faithful PR sheet (§22.8) |

**Concurrency.** Every state-mutating handler locks the PR row with `SELECT ... FOR UPDATE` (mirror of `entry_service._lock_and_require_status`) and re-checks `current_step` under the lock before advancing — two concurrent approves serialize, the loser hits a 403 because the current step no longer matches their role. `/raise` additionally locks the project row to allocate `pr_no` atomically.

### 22.6 Role-aware inbox

Each chain role's `/inbox/me` returns the PRs *that role* needs to act on, not just "PRs at my chain step":

| Role | Inbox definition |
|---|---|
| Accountant | PRs they prepared in `DRAFT` or `RETURNED` (re-raise queue) |
| Audit / EP / Finance Controller / CEO / Producer | PRs in `IN_APPROVAL` where the current PENDING step matches their role |
| Account's Team | PRs at their chain step **plus** PRs in `APPROVED` ready for mark-paid |

Implementation: `_fetch_inbox_prs(db, user, project_id)` in [`payment_requisitions.py`](../backend/app/routers/payment_requisitions.py). Per-project roles are filtered through `assert_project_access` so they only see PRs from projects they're assigned to; company-wide roles see every PR. End-to-end check: [`backend/scripts/verify_pr_inbox.py`](../backend/scripts/verify_pr_inbox.py).

### 22.7 Notifications + audit

Five new `NotificationType` enum values land in migration 0021 (added via `ALTER TYPE ... ADD VALUE` after a `COMMIT`, same trick as the cash-ledger Phase 5 work):

| Event | NotificationType | Recipients |
|---|---|---|
| `/raise` | `PR_RAISED` | First step's role (Audit) — per project scope rules |
| `/approve` (non-final) | `PR_AWAITING` | The new current-step role |
| `/approve` (final, PR→APPROVED) | `PR_APPROVED` | All Account's Team users (the mark-paid queue) |
| `/return` | `PR_RETURNED` | Accountants on this project, including the preparer |
| `/mark-paid` | `PR_PAID` | Preparer + all Producers + (for ADVANCE) EPs on this project |

Every notification carries `pr_id`, and the `NotificationPanel` deep-links PR_* clicks to `/{roleSeg}/pr/{prId}` (the per-role detail page). The actor is never their own recipient (`_notify` skips `rid == actor_id`).

Audit-log strings are deterministic and grep-able: `"PR-{n} raised"`, `"PR-{n} approved as {role} (step {k})"`, `"PR-{n} returned by {role}: {note}"`, `"PR-{n} marked PAID"`, `"PR-{n} re-raised"`. Every row carries `pr_id` so the audit trail follows the PR even if the entry rows it references are later soft-deleted.

Realtime: SSE channel `project:{id}:requisitions` broadcasts on every PR state change. Frontend `useProjectStream(projectId, "requisitions", ...)` auto-refreshes the inbox + detail surfaces.

End-to-end check: [`backend/scripts/verify_pr_notifications.py`](../backend/scripts/verify_pr_notifications.py).

### 22.8 XLSX export

`GET /payment-requisitions/{id}/export` returns a `.xlsx` rendered by [`build_pr_sheet_workbook_xlsx`](../backend/app/services/excel_service.py) that matches the production house's paper format:

- Header rows: Company, Movie, "PAYMENT REQUISITION No - NNN" (or "DAILY ADVANCE No - NNN" for ADVANCE), Raised date, Prepared by.
- 20-column line-item grid (same columns as the daily sheet) for VENDOR_PAYMENT PRs. ADVANCE PRs render a single highlighted "Authorized advance: ₹X" row instead.
- Totals row using the existing `entry_math` AMOUNT_KEYS.
- **Signature footer with actual chain state, not blank lines** — each step's box shows role + approver name + `✓ Approved` / `Pending` / `✗ Returned` + timestamp.
- Status stamp at the bottom: `PAID on DD-MM-YYYY by NAME`, `APPROVED — ready for payment`, `IN APPROVAL — chain in progress`, `RETURNED — with the preparer`, or `DRAFT`.

DRAFT PRs reject the export with 400 — there's no chain to render yet.

PDF export is deferred. End-to-end check: [`backend/scripts/verify_pr_export_and_lock.py`](../backend/scripts/verify_pr_export_and_lock.py).

### 22.9 Immutability after PAID

`_assert_not_locked_by_paid_pr(db, entry)` in [`backend/app/routers/entries.py`](../backend/app/routers/entries.py) is called from PATCH `/entries/{id}` and DELETE `/entries/{id}`. If the entry has a `payment_req_id` and the parent PR is `PAID`, the mutation is rejected with 400 + a clear message naming the PR number. The frontend [`EntryDetail.tsx`](../frontend/src/app/pages/shared/EntryDetail.tsx) surfaces a green "Locked" banner referencing the PR for the same case, so the user understands *why* edits fail before they try.

ADVANCE PRs and their breakdown entries are not directly linked through `payment_req_id` (breakdowns use `advance_pr_id` instead), so the immutability guard only fires for VENDOR_PAYMENT line items.

### 22.10 Per-role URL surface

Each of the 7 chain roles gets:

| Role | Landing | PR detail | Inbox URL |
|---|---|---|---|
| Accountant | `/accountant` (project picker) | `/accountant/pr/{prId}` | `/accountant/inbox` (+ in-project `?project_id=...`) |
| Account's Team | `/accounts-team` (project picker) | `/accounts-team/pr/{prId}` | `/accounts-team/inbox` |
| Executive Producer | `/ep` (entries dashboard) | `/ep/pr/{prId}` | `/ep/inbox` |
| Audit | `/audit` **IS** the inbox | `/audit/pr/{prId}` | `/audit` |
| Finance Controller | `/finance-controller` **IS** the inbox | `/finance-controller/pr/{prId}` | `/finance-controller` |
| CEO | `/ceo` **IS** the inbox | `/ceo/pr/{prId}` | `/ceo` |
| Producer | `/producer` (dashboard) | `/producer/pr/{prId}` | `/producer/inbox` |

The sidebar adds a "PR Inbox" link (or "PR Approvals" for Producer) with a live count badge driven by `/inbox/me/count`. The badge refreshes every 60 s; mid-session SSE on the requisitions channel doesn't trigger it (the inbox view itself does).

The shared frontend pieces — [`PRDetail.tsx`](../frontend/src/app/pages/shared/PRDetail.tsx) (header + timeline + line items + action bar + download), [`PRApprovalTimeline.tsx`](../frontend/src/app/pages/shared/PRApprovalTimeline.tsx) (vertical 7-step timeline), [`PRInbox.tsx`](../frontend/src/app/pages/shared/PRInbox.tsx) (list with status badges), [`PRReturnDialog.tsx`](../frontend/src/app/pages/shared/PRReturnDialog.tsx), [`PRMarkPaidDialog.tsx`](../frontend/src/app/pages/shared/PRMarkPaidDialog.tsx), [`AdvancePRDialog.tsx`](../frontend/src/app/pages/shared/AdvancePRDialog.tsx) — are all consumed by per-role route wrappers under `/{role}/inbox/page.tsx` and `/{role}/pr/[prId]/page.tsx`.

### 22.11 The four end-to-end scripts

A new PR-chain doctest battery sits alongside the cash-ledger one in §21:

| Script | What it asserts |
|---|---|
| [`verify_pr_chain.py`](../backend/scripts/verify_pr_chain.py) | Raise → walk 7 steps → APPROVED → PAID; return-with-reason; re-raise resets steps |
| [`verify_pr_inbox.py`](../backend/scripts/verify_pr_inbox.py) | Each role sees the right PRs at the right moment; PAID PR invisible to everyone |
| [`verify_pr_export_and_lock.py`](../backend/scripts/verify_pr_export_and_lock.py) | XLSX renders with chain footer + paid stamp; locked-entry edits are rejected with 400 |
| [`verify_pr_notifications.py`](../backend/scripts/verify_pr_notifications.py) | Each of the 5 PR_* notification types fires to the right recipients; actor never notifies themselves |
| [`verify_advance_budget_model.py`](../backend/scripts/verify_advance_budget_model.py) | Advance-PR row reduces budget once; breakdown rows excluded from both planes |

Run together:
```
cd backend
for s in verify_pr_chain verify_pr_inbox verify_pr_export_and_lock verify_pr_notifications verify_advance_budget_model verify_cash_ledger_invariant; do
  python scripts/$s.py
done
```

### 22.12 What's deferred

- Per-project configurable chains (decision D4 deferred to a future revision; the current chain is hardcoded).
- PDF export — only XLSX in v4. The download helper accepts `format=` but currently rejects anything other than xlsx.
- Bulk approve-many-PRs-at-once.
- An admin-console PR analytics dashboard (cycle time, return rate, per-step latency).
- The Cash Ledger's `FundRequest → fulfill` legacy flow stays for intra-shoot top-ups, but the *primary* path for daily advances is now the ADVANCE PR chain (decision D6).


If any of these don't match, the source of truth wins — update this doc, not the code.
