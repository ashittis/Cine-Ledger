# Cine Ledger — Frontend Documentation

---

## What is Ledger?

**Cine Ledger** is a Production Finance Operating System (v0.1) built for Indian film production companies. Its tagline sums it up well:

> *"Every rupee, every department, every day — on one ledger."*

Film productions involve dozens of departments, hundreds of vendors, and thousands of daily transactions — all flowing through multiple approval gates before money moves. Ledger replaces spreadsheets and disconnected tools with a single, role-aware system that tracks:

- **Where the budget is:** what was planned (Movie Budget), what was estimated per shoot day (Daily Budget), and what has actually been spent (Expense entries)
- **Who approved what:** a multi-step Payment Requisition (PR) chain from accountant all the way to CEO/Finance Controller
- **Where the cash is:** a real-time Cash Ledger showing releases, advances, spends, and returns per cashier
- **Who all the vendors are:** KYC-style vendor registry with PAN, GST, bank details, and document uploads
- **Compliance numbers:** GST and TDS computed per line item; vendor PAN/GST attached to budget lines

The system is built around **8 distinct roles** — Admin, Producer, Executive Producer, Accountant, Accounts Team, Audit, Finance Controller, and CEO — each with its own permissions, views, and action gates.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.2.6 (App Router, `force-dynamic`) |
| UI Library | React 18.3.1 + TypeScript 5.8.3 |
| Styling | Tailwind CSS 4.1.12 + CSS custom properties |
| Component Primitives | Radix UI (38 components) |
| Icons | Lucide React |
| Charts | Recharts |
| Forms | React Hook Form |
| Drag & Drop | React DnD (HTML5 backend) |
| Toasts | Sonner |
| Font | Manrope (400–700) |
| Real-time | Server-Sent Events (SSE) |

---

## Project Structure

```
frontend/src/
├── styles/
│   ├── index.css          # Entry point — imports globals + theme
│   ├── globals.css        # Imports tailwind.css + theme.css
│   ├── tailwind.css       # Tailwind v4 source config
│   └── theme.css          # CSS variables + @theme inline + base layer
└── app/
    ├── [role]/            # Role-scoped routes (producer, accountant, etc.)
    ├── login/             # Login page
    ├── entries/[id]/      # Shared entry detail
    ├── assets/            # Global PR sheets
    ├── components/
    │   ├── layout/        # AppShell, Sidebar, Topbar, NotificationPanel
    │   ├── shared/        # EditableSheet, dialogs, budget, daily-budget
    │   ├── search/        # GlobalSearchDialog
    │   └── ui/            # Radix UI wrappers + custom primitives
    ├── context/           # AuthContext, ConfirmDialogContext
    ├── hooks/             # useProjectStream, useAutoSave, useProjectTaxonomy, etc.
    ├── lib/               # api.ts, constants.ts, expenseTaxonomy.ts, formatters.ts
    └── pages/             # Business-logic page components per role
        ├── producer/
        ├── accountant/
        ├── accounts-team/
        ├── admin/
        ├── ep/
        └── shared/        # MovieBudgetPage, PRDetail, CashLedger, PRInbox, etc.
```

---

## Roles & Access

| Role | Slug | What They Do |
|---|---|---|
| **Admin** | `admin` | Create/manage users, projects, budget templates |
| **Producer** | `producer` | Daily dashboard, approve PRs, view burn rates |
| **Executive Producer** | `ep` | Raise expense sheets, action PRs |
| **Accountant** | `accountant` | Full data entry — expenses, budget, vendors, inventory, cash |
| **Accounts Team** | `accounts-team` | Verify entries, approve PRs at HO level |
| **Audit** | `audit` | Read-only review + PR approval trace |
| **Finance Controller** | `finance-controller` | Final PR approval before CEO |
| **CEO** | `ceo` | Final sign-off on PRs, project overview |

Role is embedded in every route: `/{role}/projects/{projectId}/{surface}`. The sidebar, action buttons, and editable fields all gate on the current user's role.

---

## Design System

### Typography

**Font Family:** Manrope — loaded via `next/font/google`, weights 400–700.  
CSS variable: `--font-sans` → applied to `body`.  
Numeric columns use Manrope with `font-feature-settings: "tnum", "lnum"` (tabular + lining figures) so money amounts align in columns without a separate monospace face.

**Base font size:** `13px` (set on `html` via `--font-size`)

| Element | Size | Weight | Line Height | Letter Spacing |
|---|---|---|---|---|
| `h1` | 20px | 600 | 1.3 | -0.02em |
| `h2` | 16px | 600 | 1.4 | -0.01em |
| `h3` | 14px | 600 | 1.4 | — |
| `h4` | 13px | 600 | 1.4 | — |
| `label` | 12px | 500 | 1.4 | — |
| `button` | 13px | 500 | 1.4 | — |
| `input` | 13px | 400 | 1.4 | — |
| body / default | 13px | 400 | — | — |
| table head | 11px | 500 | — | 0.04em |
| group label | 10px | 600 | — | 0.08em |
| badge / tag | 11px | 500 | — | — |

---

### Color Palette

All colors are CSS custom properties defined in `src/styles/theme.css` and mapped to Tailwind tokens via `@theme inline`.

#### Light Mode (`:root`)

| Token | CSS Variable | Value | Usage |
|---|---|---|---|
| Background | `--background` | `#FAFAFA` | Page/app background |
| Foreground | `--foreground` | `#0A0E1A` | Primary text, dark panel |
| Card | `--card` | `#FFFFFF` | Cards, inputs, dialogs |
| Card Foreground | `--card-foreground` | `#0A0E1A` | Text on cards |
| Popover | `--popover` | `#FFFFFF` | Dropdown menus |
| Primary | `--primary` | `#3B82F6` | Buttons, active states, links |
| Primary Hover | `--primary-hover` | `#2563EB` | Button hover |
| Primary Foreground | `--primary-foreground` | `#FFFFFF` | Text on primary |
| Secondary | `--secondary` | `#F4F4F5` | Subtle backgrounds, hover fills |
| Secondary Foreground | `--secondary-foreground` | `#0A0E1A` | Text on secondary |
| Muted | `--muted` | `#F4F4F5` | Disabled/inactive fills |
| Muted Foreground | `--muted-foreground` | `#71717A` | Placeholder, secondary text |
| Border | `--border` | `rgba(10,14,26,0.08)` | Default dividers |
| Border Strong | `--border-strong` | `rgba(10,14,26,0.12)` | Emphasized dividers |
| Input | `--input` | `rgba(10,14,26,0.12)` | Input border |
| Input Background | `--input-background` | `#FFFFFF` | Input fill |
| Destructive | `--destructive` | `#EF4444` | Delete, error, danger |
| Success | `--success` | `#10B981` | Positive states, group labels |
| Warning | `--warning` | `#F59E0B` | Warning, amber states |
| Danger | `--danger` | `#EF4444` | Alias for destructive |
| Ring | `--ring` | `#3B82F6` | Focus outline |
| Switch Background | `--switch-background` | `#D4D4D8` | Toggle off-state |

#### Dark Mode (`.dark`)

| Token | Value |
|---|---|
| Background | `#0A0A0A` |
| Foreground | `#FAFAFA` |
| Card | `#111113` |
| Secondary / Muted | `#1C1C1F` |
| Muted Foreground | `#A1A1AA` |
| Border | `rgba(255,255,255,0.08)` |
| Border Strong | `rgba(255,255,255,0.12)` |
| Input Background | `#111113` |
| Switch Background | `#3F3F46` |

#### Sidebar Tokens

| Token | Light | Dark |
|---|---|---|
| `--sidebar` | `#FFFFFF` | `#0A0A0A` |
| `--sidebar-foreground` | `#52525B` | `#A1A1AA` |
| `--sidebar-primary` | `#3B82F6` | `#3B82F6` |
| `--sidebar-accent` | `#F4F4F5` | `#1C1C1F` |
| `--sidebar-border` | `rgba(10,14,26,0.06)` | `rgba(255,255,255,0.06)` |

#### Status Badge Colors

| Status | Background | Text |
|---|---|---|
| Pending | `#FFFBEB` | `#B45309` |
| Under Review | `#EFF6FF` | `#1D4ED8` |
| Approved | `#ECFDF5` | `#047857` |
| Flagged | `#FEF2F2` | `#B91C1C` |
| Released | `#064E3B` | `#FFFFFF` |

#### Chart Colors

| Token | Value | Semantic |
|---|---|---|
| `--chart-1` | `#3B82F6` | Primary series (blue) |
| `--chart-2` | `#71717A` | Secondary series (gray) |
| `--chart-3` | `#10B981` | Positive / success (emerald) |
| `--chart-4` | `#F59E0B` | Warning / amber |
| `--chart-5` | `#A855F7` | Accent / purple |
| `--chart-grid` | `rgba(10,14,26,0.06)` | Grid lines |
| `--chart-axis` | `#A1A1AA` | Axis labels |

---

### Spacing & Sizing

| Usage | Value | Tailwind |
|---|---|---|
| Border radius (base) | `0.5rem` | `rounded-lg` |
| Border radius (sm) | `calc(0.5rem - 4px)` | `rounded-sm` |
| Border radius (md) | `calc(0.5rem - 2px)` | `rounded-md` |
| Border radius (xl) | `calc(0.5rem + 4px)` | `rounded-xl` |
| Sidebar width | `220px` | `w-[220px]` |
| Topbar height | `48px` | `h-12` |
| Brand area height | `56px` | `h-14` |
| Button (default) | `h-8 px-3` | — |
| Button (sm) | `h-7 px-2.5` | — |
| Button (lg) | `h-9 px-4` | — |
| Button (icon) | `size-8` | — |
| Input height | `h-8` | — |
| Table head height | `h-9` | — |
| Sidebar nav item | `h-8 px-2` | — |
| Topbar icon buttons | `h-7 w-7` | — |
| Search bar | `h-7 px-2` | — |

---

### Shadows

| Usage | Value |
|---|---|
| Card / table row | `0 1px 2px rgba(10,14,26,0.04)` |
| Dialog / sheet | `0 10px 30px rgba(10,14,26,0.12)` |
| Focus ring | `ring-[2px] ring-primary/30` |

---

## Layout Shell

**File:** `src/app/components/layout/AppShell.tsx`

```
┌─────────────────────────────────────────────┐
│  Sidebar (220px)  │  Topbar (h-12)           │
│                   ├──────────────────────────│
│                   │  <main> (flex-1 scroll)  │
│                   │                          │
└─────────────────────────────────────────────┘
```

```tsx
<div className="flex h-screen overflow-hidden bg-background">
  <Sidebar />                          // 220px fixed
  <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
    <Topbar />                         // h-12, border-b
    <main className="flex-1 overflow-y-auto">
      {children}
    </main>
  </div>
</div>
```

---

## Sidebar

**File:** `src/app/components/layout/Sidebar.tsx`

### Dimensions

| Part | Value |
|---|---|
| Width | `220px` fixed, `flex-shrink-0` |
| Brand link height | `h-14` (56px) |
| Nav padding | `px-2 py-2` |
| Nav item height | `h-8` (32px) |
| Nav item padding | `px-2` |
| Nav item text | `13px` |
| Group label text | `10px` uppercase, `tracking-[0.08em]` |
| Icon size | `14px`, strokeWidth `1.5` |
| Active rail | `w-[2px]`, `top-1.5 bottom-1.5`, left edge |
| Badge size | `min-w-[18px] h-[18px]`, `rounded-full` |
| Badge text | `10px` font-medium, tabular-nums |

### Colors

| State | Background | Text |
|---|---|---|
| Default | — | `text-sidebar-foreground` (`#52525B`) |
| Hover | `bg-sidebar-accent` (`#F4F4F5`) | `text-foreground` |
| Active | `bg-sidebar-accent` | `text-foreground font-medium` |
| Active rail | `bg-primary` (`#3B82F6`) | — |
| Icon (default) | — | `text-primary` |
| Muted (back link) | — | `text-muted-foreground` |
| Group label | — | `text-emerald-600` (`#10B981`) |
| Badge | `bg-primary` | `text-primary-foreground` |
| Brand | `bg-sidebar` | `text-foreground` |
| Border | `border-sidebar-border` | — |

### Navigation Groups (inside project — Accountant)

| Group | Items |
|---|---|
| REGISTRATIONS | Vendor Registration, Inventory |
| EXECUTE | New Payment Requisition, PR Inbox, Pending PR, PR Sheets |
| CASH | Cash Ledger, (H/O Cash Ledger for accounts-team) |
| TRACK | Budget Breakdown |
| PLAN | Total Movie Budget, Movie Budget, Shoot Schedules |

Chain reviewer roles (producer, ep, audit) inside a project get only **PR Inbox**.  
CEO / Finance Controller get the full surface list but in view-only mode.

### PR Inbox Badge

Polls `/payment-requisitions/inbox/me/count` every 60 s. Shown as a blue pill badge (`bg-primary`) next to "PR Inbox" for all chain roles. Displays `99+` if count exceeds 99.

---

## Topbar (Navbar)

**File:** `src/app/components/layout/Topbar.tsx`

### Dimensions

| Part | Value |
|---|---|
| Height | `h-12` (48px) |
| Padding | `px-5` |
| Border | `border-b border-border` |
| Background | `bg-background` |

### Breadcrumbs

- Font: `12px`
- Separator: `ChevronRight` 12px, `text-muted-foreground/60`
- Parent crumb: `text-muted-foreground` → `hover:text-foreground`
- Active (last) crumb: `text-foreground font-medium`
- Dynamic URL segments (UUIDs, dates, numeric IDs) are skipped
- Segment labels are mapped via `SEGMENT_LABELS` constant

### Right Zone (left to right)

| Element | Size | Notes |
|---|---|---|
| Search button | `h-7 px-2`, `border border-border`, `rounded-md`, `12px` text | Hidden on mobile (`hidden md:flex`) |
| Search icon | `13px`, strokeWidth `1.5` | `Search` from Lucide |
| Shortcut kbd | `10px mono`, `h-4 px-1`, `bg-secondary border-border rounded` | Shows `⌘F` |
| Dark mode toggle | `h-7 w-7`, `rounded-md` | `Sun` / `Moon` 14px |
| Notifications bell | `h-7 w-7`, `rounded-md` | `Bell` 14px; unread dot: `w-1.5 h-1.5 bg-primary` at `top-1 right-1` |
| User avatar | `h-6 w-6`, `rounded-md`, `bg-foreground text-background` | 2-letter initials, `10px font-semibold` |
| Dropdown | `w-56`, align end | Name `12px font-medium`, role `11px muted`; Change Password + Sign Out `12px` |

### Global Search Shortcut

`Cmd+F` / `Ctrl+F` opens `GlobalSearchDialog`. `preventDefault` overrides the browser's native Find.

---

## Login Page

**File:** `src/app/pages/Login.tsx`  
**Route:** `/login`

### Layout

Two-column grid (`lg:grid-cols-2`), full viewport height (`min-h-screen`).

### Left Panel (hidden on mobile)

| Property | Value |
|---|---|
| Background | `bg-foreground` (`#0A0E1A`) |
| Text color | `text-background` (`#FFFFFF`) |
| Padding | `p-12` |
| Dot grid overlay | `radial-gradient` dots, 24px grid, 1px dots, 4% opacity |
| Cinema image | `opacity-[0.30]`, `object-cover`, full bleed |
| Brand name | `16px font-semibold tracking-[-0.02em]` |
| Company sub-label | `11px uppercase tracking-[0.12em] text-background/60` |
| Tagline | `28px font-semibold leading-[1.15] tracking-[-0.02em]`, max-w-md |
| Divider | `h-px w-12 bg-background/20 my-6` |
| Sub-caption | `12px text-background/60` |
| Version stamp | `11px text-background/40 font-mono tabular-nums` |

### Right Panel — Form

| Property | Value |
|---|---|
| Padding | `p-6 lg:p-12` |
| Max width | `max-w-[360px]` |
| Heading | `20px font-semibold tracking-[-0.02em] text-foreground` |
| Sub-heading | `13px text-muted-foreground mt-1` |
| Form spacing | `space-y-3 mt-8` |
| Field spacing | `space-y-1.5` |
| Labels | `12px font-medium text-foreground` |
| Inputs | Standard `Input` component — `h-8 border-border bg-card 13px` |
| Error input | `border-red-400 focus-visible:ring-red-400` |
| Error text | `12px text-red-500` |
| Submit button | `w-full h-9` (Button `lg` size) |
| Forgot password | `11px text-primary hover:underline` |
| Footer note | `11px text-muted-foreground text-center mt-6` |

### Mobile Wordmark (visible only on small screens)

| Property | Value |
|---|---|
| Brand name | `18px font-semibold tracking-[-0.02em] text-foreground` |
| Sub-label | `10px uppercase tracking-[0.12em] text-muted-foreground` |

---

## Global Search

**File:** `src/app/components/search/GlobalSearchDialog.tsx`  
**Trigger:** `Cmd+F` / `Ctrl+F` (from Topbar) or clicking the Search bar button

- Opens as a Dialog (modal)
- Queries `/projects/{id}/budget-lines` and `/projects/{id}/entries` with `fresh: true`
- Results rendered as `BudgetLineSearchRows` or `SearchResultsTable`
- Keyboard navigation through results (arrow keys)
- `{ fresh: true }` bypasses the 30 s GET cache

---

## UI Component Library

All primitives are in `src/app/components/ui/`. They wrap Radix UI with custom Tailwind styling and Class Variance Authority (`cva`) for variants. The `cn()` utility (`clsx` + `tailwind-merge`) composes class names.

### Button

**File:** `ui/button.tsx`

| Variant | Classes |
|---|---|
| default | `bg-primary text-primary-foreground hover:bg-primary-hover` |
| destructive | `bg-destructive text-destructive-foreground` |
| outline | `border border-border bg-card text-foreground hover:bg-secondary` |
| secondary | `bg-secondary text-secondary-foreground hover:bg-secondary/70` |
| ghost | `text-foreground hover:bg-secondary` |
| link | `text-primary underline-offset-4 hover:underline` |

| Size | Classes |
|---|---|
| default | `h-8 px-3` |
| sm | `h-7 px-2.5 text-[12px]` |
| lg | `h-9 px-4` |
| icon | `size-8` |

Base: `13px font-medium`. Focus: `ring-[2px] ring-primary/30`.

### Input

**File:** `ui/input.tsx`

`h-8 px-2.5 py-1 border border-border rounded-md bg-card text-[13px]`  
Focus: `border-primary ring-[2px] ring-primary/20`  
Invalid: `ring-destructive/20 border-destructive`

### Label

**File:** `ui/label.tsx`

`12px font-medium` — matches the base `label` style.

### Badge

**File:** `ui/badge.tsx`

Base: `11px font-medium h-5 px-1.5 rounded`

| Variant | Classes |
|---|---|
| default | `bg-primary text-primary-foreground` |
| secondary | `bg-secondary text-secondary-foreground` |
| destructive | `bg-destructive text-destructive-foreground` |
| outline | `border-border text-foreground hover:bg-secondary` |

### Card

**File:** `ui/card.tsx`

`bg-card text-card-foreground rounded-lg border border-border shadow-[0_1px_2px_rgba(10,14,26,0.04)]`

| Part | Classes |
|---|---|
| CardHeader | `px-5 pt-5 gap-1` |
| CardTitle | `leading-none` (h4 style — 13px 600) |
| CardDescription | `text-muted-foreground` |
| CardContent | `px-5 pb-5` |
| CardFooter | `flex items-center px-5 pb-5` |

### Table

**File:** `ui/table.tsx`

| Part | Classes |
|---|---|
| TableHead | `11px uppercase tracking-[0.04em] font-medium h-9 px-3` |
| TableRow | `hover:bg-secondary/40 data-[state=selected]:bg-secondary` |
| TableCell | `13px px-3 py-2.5 whitespace-nowrap` |

### Tabs

**File:** `ui/tabs.tsx`

`TabsList`: `bg-muted text-muted-foreground h-9 rounded-xl p-[3px]`  
`TabsTrigger` inactive: `text-muted-foreground hover:text-foreground`  
`TabsTrigger` active: `bg-card text-primary font-semibold shadow-sm`

### Dialog

**File:** `ui/dialog.tsx`

`DialogContent`: `max-w-[440px] p-5 bg-card border-border shadow-[0_10px_30px_rgba(10,14,26,0.12)]`  
`DialogTitle`: `15px font-semibold tracking-[-0.01em]`  
`DialogDescription`: `12px text-muted-foreground`

### Sheet (Drawer)

**File:** `ui/sheet.tsx`

`SheetContent (right)`: `w-3/4 sm:max-w-sm border-l border-border shadow-[0_10px_30px_rgba(10,14,26,0.12)]`  
`SheetHeader`: `h-12 px-5 border-b border-border`  
`SheetFooter`: `mt-auto px-5 py-4 border-t border-border`  
Animation: 300 ms close, 500 ms open.

### Select / Dropdown / Combobox

All use Radix UI primitives with `12px–13px` text, `border-border`, `bg-popover` fill, `rounded-md` radius, and `shadow-[0_4px_12px_rgba(10,14,26,0.08)]`.

---

## Pages & Screens

### Login (`/login`)

Branded two-panel screen. Left panel has the Cine Ledger logo and tagline. Right panel is email + password form. On success the API returns a bearer token stored in `localStorage`; the root page redirects to the role's home.

---

### Role Landing Pages

Each role lands on a different home after login:

- **Producer** → `ProducerDashboard` — a daily-view card grid showing active projects with burn-rate bars, PR counts, and cash-in-hand summaries.
- **Accountant / Accounts Team / Audit / CEO / Finance Controller** → `RoleProjectPicker` — a card grid of projects the user is assigned to. Clicking a card enters the project workspace.
- **EP** → Directly opens the Expense Sheet for their assigned project.
- **Admin** → `AdminConsole` — user and project management CRUD.

---

### Project Workspace

Once inside a project the URL becomes `/{role}/projects/{projectId}/{surface}`. The shell renders:

- A `ProjectWorkspaceHeader` with the project code/name and a back link.
- The `Sidebar` switches to project-scoped navigation (see Sidebar section above).
- The `Topbar` shows the breadcrumb trail for the current surface.

**ProjectWorkspaceHeader sizing:**
- Padding: `py-4 px-6`
- Back button: `h-7`, muted text
- Project name: `18px font-semibold tracking-[-0.02em] text-primary`
- Project code: `12px font-mono text-muted-foreground`
- Production house: `11px text-muted-foreground`
- Stats labels: `10px uppercase text-emerald-600 font-semibold`

---

### New PR / Expense Sheet (`/accountant/projects/{id}/expenses`)

The primary daily data-entry surface for Accountants.

- Date navigation bar (`DateStripNav`) — arrows step one day; "Today" jumps back.
- Above the grid: PR number badge auto-increments per project (`next_payment_req_no`).
- `SpreadsheetEntryGrid` — a tab-driven spreadsheet with one row per expense line. Columns include:
  - Entry #, Date, Vendor / Party Name, Category, Department
  - Head of Expense, Sub-Head (taxonomy dropdowns)
  - Total Bill Amount, Advance Paid, Amount to be Paid
  - GST Amount (auto-computed via formula), TDS Amount, Net Payable
  - Payment Mode (Cash / NEFT / RTGS / Cheque / UPI)
  - Description, Documents (upload slot)
- **Autosave:** each cell change debounces 600 ms then PATCHes the entry.
- **Status indicator:** shows "Saving…" / "Saved" / "Error" per row.
- **Keyboard nav:** Tab, Enter, arrow keys move between cells. Paste (TSV from Excel) fills multiple cells.

---

### Movie Budget (`/{role}/projects/{id}/movie-budget`)

A workbook-style budget editor — the closest thing to a shared Excel in the app.

**Structure:**
- Multiple named **sheets** (tabs) per project, each a full `EditableSheet` grid.
- Rows are **Budget Lines** grouped by color-coded sections (Salmon, Yellow, Green, Blue, Gray).
- Default columns: Head, Sub-Head, Particular, Vendor Name, Unit, No. of Units, Qty/Unit, Rate, Budgeted Amount, Paid Amount, Balance, PAN, GST, Bank Account, IFSC, Location, Note.

**Features:**
- **Add Column dialog** — add custom columns to any sheet.
- **Column Manager sheet** — reorder, show/hide, resize columns. Persisted per user per sheet in `localStorage`.
- **Row drag-reorder** (React DnD) and keyboard fill-down.
- **Formula columns** — e.g., `=Rate * Units` auto-computes Budgeted Amount; `=BudgetedAmount * 18%` computes GST.
- **Undo/Redo stack** — up to N steps back within a session.
- **Save Template dialog** — snapshot current budget structure as a reusable template.
- **Apply Template dialog** — apply a saved template; shows diff preview of what will change.
- **Import Preview dialog** — preview imported budget lines before committing.
- **BudgetSummaryView** header card — Total Budget / Spent / Balance with tone-coded colours (green = healthy, amber = tight, red = over).

---

### Daily Budget (`/{role}/projects/{id}/daily-budget`)

Tracks the per-shoot-day budget and burn rate.

**Schedule Index:** card grid of all shoot schedules for the project. Each `ShootBurnDashboardCard` shows:
- Schedule name, location, days count.
- Burn bar: `given_grand_total` vs `estimated_grand_total` as a percentage.

**Clicking a schedule** opens the Schedule Detail with three tabs:

1. **Index** — `ShootScheduleGrid`: list of shoot days with date, location, estimated budget, given budget, lock state.
2. **Estimated Budget** — `BudgetAllocationWizard` style editor.
3. **Daily Sheets** — `DateStripNav` + per-day grid of actual spend lines linked to entries.

---

### Cash Ledger (`/{role}/projects/{id}/cash-ledger`)

Dual-plane cash position for the project.

**Summary cards at top:**
- Gross Released (HO → Accountant)
- Total Returned (Accountant → HO)
- Net Advance (in accountant's hands)
- Cash Spent
- Cash in Hand

**Ledger table:**

| Kind | Direction | Initiated By |
|---|---|---|
| Release | In (to cashier) | Accounts Team |
| Return | Out (back to HO) | Accountant |
| Spend | Out (vendor paid) | Accountant |
| Spend (non-cash) | Out (bank transfer) | Accountant |

---

### PR (Payment Requisition) Detail (`/{role}/projects/{id}/pr/{prId}`)

**Header:** PR number badge, type badge, status badge, title, prepared-by, dates.  
**Line Items table:** vendor, head/sub-head, bill amount, advance, net payable, GST, TDS, payment mode, documents.  
**Approval Timeline** (`PRApprovalTimeline`): step-by-step visual from Prepared → Raised → Approved → Paid.  
**Document tabs:** Bill Copy, Agreement, Aadhaar / GST certificate, Other.

**PR Statuses:** `draft → in_approval → approved → paid / returned`

---

### PR Inbox (`/{role}/pr/` or `/{role}/projects/{id}/inbox`)

Split inbox:
- **Action Needed** — PRs at the current user's step in the chain.
- **In Progress** — PRs the user has seen but are waiting for other approvers.

---

### Budget Breakdown (`/{role}/projects/{id}/breakdown`)

Phase-grouped drill-down:
- Outer tabs: **Pre Production / Shooting / Post Production / Finance**
- Each phase expands Heads → Sub-Heads → individual budget lines
- Per-line: budgeted amount, paid amount, balance, entry count

---

### Vendors (`/{role}/projects/{id}/vendors`)

KYC-style vendor registry. Per-vendor: PAN, GST, bank account, IFSC, account name. Document uploads: Cancelled Cheque, PAN Card, GST Certificate, Other.

---

### Admin Console (`/admin`)

Three tabs: **Users** (invite, deactivate, change roles), **Projects** (create, assign), **Templates** (save / load / delete budget templates).

---

## Core Components

### AppShell

Wraps every authenticated page. Renders `Sidebar` on the left and `Topbar` at the top, with the page content in the main area.

### EditableSheet

The lightweight spreadsheet at the heart of the app. Used in Movie Budget, Daily Budget, Inventory, and Expense Sheet.

**Column types:** `text`, `number`, `select`, `computed`, `action`, `date`

**Key capabilities:**
- Column resize and reorder (drag handle)
- Keyboard navigation (Tab, Enter, arrow keys)
- Fill-down (select cells, drag fill handle)
- Paste from clipboard (TSV — works from Excel/Google Sheets)
- Per-row section grouping with color-coded headers
- Row drag-reorder (React DnD)
- Formula evaluation (`=I*18%` where `I` is column I of the same row)
- Undo/Redo stack within a session
- Layout persistence in `localStorage` (key: `sheet-layout-v2:{storageKey}`)

---

## Data Models (Key Types)

```typescript
type Role = "admin" | "producer" | "executive_producer" | "accountant" |
            "accounts_team" | "audit" | "finance_controller" | "ceo"

interface AuthUser {
  id: string; name: string; email: string; role: Role;
  is_active: boolean; project_ids: string[];
}

interface Project {
  id: string; name: string; code: string;
  budget_total: number; total_spent: number; entry_count: number;
  gross_released?: number; total_returned?: number; net_advance?: number;
  cash_spent?: number; cash_in_hand?: number;
}

interface BudgetLineApi {
  id: string; project_id: string;
  head_of_expense: string; sub_head_of_expense: string;
  particular_name: string; vendor_name: string;
  budgeted_amount: number; paid_amount: number; balance: number;
  pan_number: string; gst_number: string;
  bank_account_number: string; ifsc_code: string;
}

interface DayEntry {
  id: string; project_id: string;
  category: string; department: string;
  head_of_expense?: string; sub_head_of_expense?: string;
  net_payable: number; entry_date: string; entry_number: number;
  vendor_name: string; total_bill_amount: string;
  gst_amount: string; tds_amount: string;
  payment_mode: string; status: string;
}

interface PRDetailData {
  id: string; pr_no: number;
  pr_type: "vendor_payment" | "advance";
  status: "draft" | "in_approval" | "approved" | "paid" | "returned";
  line_items: PRLineItem[];
  raised_at?: string; approved_at?: string; paid_at?: string;
}

interface CashLedgerRow {
  kind: "release" | "return" | "spend" | "spend_noncash";
  date: string; in_amount: number; out_amount: number; balance: number;
}
```

---

## API & Networking

- **Base URL:** `/api/v1` (proxied to `http://127.0.0.1:8000/api` in development)
- **Auth:** `Authorization: Bearer {token}` — token stored in `localStorage`
- **Client ID:** `X-Client-Id: {tabUUID}` — per-tab UUID for SSE echo suppression
- **GET Cache:** 30 s in-memory cache; bypass with `api.get(path, { fresh: true })`

### API Client Methods

```typescript
api.get<T>(path, opts?)        // GET with cache
api.post<T>(path, body?)       // POST JSON
api.patch<T>(path, body?)      // PATCH JSON
api.put<T>(path, body?)        // PUT JSON
api.delete<T>(path)            // DELETE
api.upload<T>(path, formData)  // multipart upload
api.download(path, filename)   // trigger file download
```

### Real-Time (SSE)

Five SSE channels per project: `budget-lines`, `entries`, `estimated-budget`, `funds`, `requisitions`.

Each event carries a `type` (created / updated / deleted) and a `client_id`. Events with matching `client_id` are dropped (self-echo suppression). On a remote event the relevant GET cache path is busted and the component re-fetches. Auto-reconnect uses exponential backoff (1 s → 15 s cap).

### Custom Hooks

| Hook | Purpose |
|---|---|
| `useProjectStream` | Subscribe to an SSE channel; calls `onEvent` per server event |
| `useAutoSave` | Debounce (600 ms) + in-flight coalescing for row saves |
| `useProjectTaxonomy` | Fetch merged static + custom taxonomy; `addHead / addSubhead` mutations |
| `useProjectLocations` | Fetch location list for a project |
| `useNotifications` | Poll `/notifications` on a timer |

---

## Expense Taxonomy

Two-level hierarchy: **Head of Expense** → **Sub-Head of Expense**.

Static taxonomy in `lib/expenseTaxonomy.ts`. Each project can extend it with custom heads/sub-heads (stored server-side, merged in `useProjectTaxonomy`).

Phase mapping:

| Phase | Example Heads |
|---|---|
| Pre Production | PRE PRODUCTION |
| Shooting | ARTISTE DEPARTMENT, TECHNICIAN DEPARTMENT, SHOOTING EXPENSES |
| Post Production | POST PRODUCTION |
| Finance | Finance-level heads |

---

## PR Approval Workflow

```
Accountant (prepares)
    → Accountant (raises)
        → Accounts Team (verifies)
            → Audit (reviews)
                → Finance Controller (approves)
                    → CEO (final sign-off)
                        → Accounts Team (marks paid)
```

At any step an approver can **Return** the PR with a reason, sending it back to draft. `PRChainPickerDialog` allows admin to override the chain for a specific PR.

---

## Financial Year

`lib/financialYear.ts` computes the current FY (April–March cycle) and generates a label like `FY 2025–26`. Shown as a breadcrumb tile in the Topbar when a `?fy=…` param is present.

---

## Formatting Utilities (`lib/formatters.ts`)

| Formatter | Output Example |
|---|---|
| `formatINR(amount)` | ₹1,23,456 |
| `formatEntryNumber(n)` | E-0042 |
| `formatPRNumber(n)` | PR-007 |
| `budgetTone(spent, total)` | "healthy" / "tight" / "over" |
| `formatDate(iso)` | 11 Jun 2026 |

---

## Key Architectural Patterns

**1. Optimistic state + SSE sync** — Components keep local state and autosave. SSE events from other clients bust the cache and trigger a fresh fetch, so the UI converges without polling.

**2. Per-surface layout persistence** — `EditableSheet` saves column widths and order to `localStorage` under key `sheet-layout-v2:{storageKey}`.

**3. Debounced autosave with coalescing** — `useAutoSave` debounces 600 ms per row. While a PATCH is in-flight new changes queue; once the request settles the queued diff runs immediately.

**4. Formula evaluation in sheets** — Columns declare `formula: "=I*18%"`. At render time the evaluator resolves column letters to the current row's values and computes the result.

**5. Role-gated view modes** — The same page component is used across roles. Editable controls, action buttons, and dialogs check the current role from `AuthContext` before rendering.

**6. Dialog-driven workflows** — Every irreversible action (Release, Spend, Return, Mark Paid, Delete) opens a confirmation dialog.

**7. Dual financial planes** — Each project has two orthogonal positions: **Budget plane** (Movie Budget) and **Cash plane** (Cash Ledger), tracked independently.
