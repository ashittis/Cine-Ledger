# Cine Ledger — Full Frontend Visual Redesign

## Context

The current Cine Ledger UI is functionally complete but visually reads as an internal admin tool ("Streamlit-like"): inconsistent hex values scattered across pages, IBM Plex loaded from Google Fonts CDN, a blue "CL" badge logo, flat KPI cards with no number formatting hierarchy, naked tables without sticky headers or right-aligned numerics, a near-empty topbar, and rainbow-tinted dashboards. The goal is a polished, professional finance/accounting SaaS aesthetic with proper typography, restrained color use, and finance-grade data presentation.

**Direction (locked):**
- Aesthetic: **Linear / Vercel minimal monochrome** — black/white/gray base with one accent, razor-thin borders, tight spacing, small UI text, big display numbers.
- Primary accent: **Electric blue `#3B82F6`** (hover `#2563EB`). Status colors (red/green/yellow) used only for status, never decoration.
- Fonts: **Manrope (UI) + JetBrains Mono (numbers)** via `next/font/google`.
- Brand: wordmark only — **remove the "CL" badge** entirely.
- Scope: **full revamp, 3-phase rollout** — foundation + shell first, then high-traffic pages, then long-tail.

---

## Design System (new tokens)

All values live in [frontend/src/styles/theme.css](../frontend/src/styles/theme.css). Variable **names** are preserved so every existing shadcn primitive and component inherits the new look automatically.

### Palette (light)
| Token | Value | Notes |
|---|---|---|
| `--background` | `#FAFAFA` | App canvas |
| `--foreground` | `#0A0E1A` | Near-black, not pure black |
| `--card` | `#FFFFFF` | Card surface |
| `--primary` | `#3B82F6` | Electric blue |
| `--primary-hover` (NEW) | `#2563EB` | Button hover |
| `--secondary` / `--muted` / `--accent` | `#F4F4F5` | Subtle bg |
| `--muted-foreground` | `#71717A` | Secondary text |
| `--border` | `rgba(10,14,26,0.08)` | Hairline |
| `--border-strong` (NEW) | `rgba(10,14,26,0.12)` | Emphasized |
| `--ring` | `#3B82F6` | Focus ring |
| `--destructive` | `#EF4444` | |
| `--success` | `#10B981` | |
| `--warning` | `#F59E0B` | |

**Status pairs (bg / text):**
- Pending: `#FFFBEB` / `#B45309`
- Under-review: `#EFF6FF` / `#1D4ED8`
- Approved: `#ECFDF5` / `#047857`
- Flagged: `#FEF2F2` / `#B91C1C`
- Released: `#064E3B` / `#FFFFFF`

**Sidebar tokens:** `--sidebar: #FFFFFF`, `--sidebar-foreground: #52525B`, `--sidebar-accent: #F4F4F5`, `--sidebar-border: rgba(10,14,26,0.06)`

**Chart tokens:** `--chart-1: #3B82F6`, `--chart-2: #71717A`, `--chart-3: #10B981`, `--chart-4: #F59E0B`, `--chart-5: #A855F7`, `--chart-grid: rgba(10,14,26,0.06)` (NEW), `--chart-axis: #A1A1AA` (NEW)

### Type scale
- `--font-size: 13px` (down from 16) — drives the compact UI feel.
- Body: **Manrope** 400/500/600/700 with `font-feature-settings: "ss01","cv11"`.
- Numbers: **JetBrains Mono** 400/500 with `tnum`. Applied via `.font-mono` and `[class*="tabular-nums"]`.
- Headings: h1 `20px`, h2 `16px`, h3 `14px`, h4 `13px` — all weight 600.

### Dark mode
Mirror with `#0A0A0A` bg, `#FAFAFA` fg, primary stays `#3B82F6`, borders `rgba(255,255,255,0.08)`. Delete the existing oklch values in [theme.css:58-93](../frontend/src/styles/theme.css#L58-L93).

---

## Phase 1 — Foundation + Shell (atomic; ship together)

### 1.1 Tokens — [frontend/src/styles/theme.css](../frontend/src/styles/theme.css)
- Rewrite `:root` ([L3-56](../frontend/src/styles/theme.css#L3-L56)) and `.dark` ([L58-93](../frontend/src/styles/theme.css#L58-L93)) per palette above.
- In `@theme inline` ([L95-147](../frontend/src/styles/theme.css#L95-L147)) expose new tokens: `--color-primary-hover`, `--color-border-strong`, `--color-chart-grid`, `--color-chart-axis`.
- In `@layer base` ([L149-213](../frontend/src/styles/theme.css#L149-L213)): replace `font-family: 'IBM Plex Sans'` with `var(--font-sans)`, `.font-mono` with `var(--font-mono)`, tighten heading sizes per scale above.

### 1.2 Fonts — `next/font` migration
- **Delete** [frontend/src/styles/fonts.css](../frontend/src/styles/fonts.css) (Google Fonts CDN import).
- Remove `@import './fonts.css';` from [frontend/src/styles/index.css:1](../frontend/src/styles/index.css#L1).
- [frontend/src/app/layout.tsx](../frontend/src/app/layout.tsx): add `next/font/google` imports for Manrope (400/500/600/700, `variable: "--font-sans"`) and JetBrains_Mono (400/500, `variable: "--font-mono"`). Set `className={\`${manrope.variable} ${mono.variable} antialiased\`}` on `<body>`. Add `metadata.themeColor = "#FAFAFA"`.

### 1.3 Sidebar — [frontend/src/app/components/layout/Sidebar.tsx](../frontend/src/app/components/layout/Sidebar.tsx)
- Width `w-56` → `w-[220px]` ([L129](../frontend/src/app/components/layout/Sidebar.tsx#L129)).
- Replace every hardcoded hex (`#DFE1E6`, `#F4F5F7`, `#2563EB`, `#E8F0FE`, `#172B4D`, `#0052CC`, `#42526E`, `#6B778C`) with token classes (`border-sidebar-border`, `bg-sidebar-accent`, `text-foreground`, `text-sidebar-foreground`, etc.).
- **Brand block ([L131-142](../frontend/src/app/components/layout/Sidebar.tsx#L131-L142)):** kill the blue 28×28 CL badge. Replace with a single `<span className="font-semibold text-[15px] tracking-[-0.02em] text-foreground">Cine Ledger</span>` in `px-4 h-14 flex items-center border-b border-sidebar-border`.
- **Nav items ([L145-164](../frontend/src/app/components/layout/Sidebar.tsx#L145-L164)):** `h-8 px-2 rounded-md text-[13px]`. Active = `bg-sidebar-accent text-foreground font-medium` + an absolute-positioned 2px blue marker `<span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-primary" />` (wrap link in `relative`). Icon: `size={14} strokeWidth={1.5}`.
- **User block ([L167-193](../frontend/src/app/components/layout/Sidebar.tsx#L167-L193)):** avatar 24×24 `rounded-md bg-foreground text-background`, name `text-[12px] font-medium`, role `text-[11px] text-muted-foreground`. Move Change Password / Sign Out into the Topbar user menu (delete from sidebar).
- Extract the `<Dialog>` change-password form ([L197-225](../frontend/src/app/components/layout/Sidebar.tsx#L197-L225)) into a new `frontend/src/app/components/layout/ChangePasswordDialog.tsx` consumed by Topbar.

### 1.4 Topbar — [frontend/src/app/components/layout/Topbar.tsx](../frontend/src/app/components/layout/Topbar.tsx)
Rewrite the whole 30-line file. Layout: `h-12 px-5 border-b border-border bg-background flex items-center`.
- **Left:** breadcrumb using existing [components/ui/breadcrumb.tsx](../frontend/src/app/components/ui/breadcrumb.tsx). Derive from `usePathname()` via a segment→label map. Project name pulled like [ProjectWorkspaceHeader.tsx](../frontend/src/app/components/shared/ProjectWorkspaceHeader.tsx). Style: `text-[12px] text-muted-foreground hover:text-foreground`, separator `<ChevronRight size={12} strokeWidth={1.5} />`.
- **Right (`ml-auto flex items-center gap-1`):**
  1. Fake-input search trigger `h-7 px-2 rounded-md border border-border bg-card` containing `<Search size={13} /> Search... <kbd>⌘K</kbd>` — placeholder onClick for Phase 2 command palette.
  2. Bell: `h-7 w-7 rounded-md hover:bg-secondary`, `<Bell size={14} strokeWidth={1.5} />`, unread indicator is a 6px blue dot (`bg-primary`) — drop the numeric count badge.
  3. User menu: new `<DropdownMenu>` (use [components/ui/dropdown-menu.tsx](../frontend/src/app/components/ui/dropdown-menu.tsx)), trigger is 24×24 mono-initial avatar, items: user header / Change Password / Sign Out.

### 1.5 NotificationPanel — [frontend/src/app/components/layout/NotificationPanel.tsx](../frontend/src/app/components/layout/NotificationPanel.tsx)
- Width `w-80` → `w-[380px]`.
- Header `px-5 h-12 border-b border-border`, title `text-[13px] font-semibold`, unread-count `<Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-mono">`.
- List items: `px-5 py-3 border-b border-border hover:bg-secondary/50`. Unread = leading 6px blue dot + message in `text-foreground font-medium`. Read = `pl-[14px] text-muted-foreground`.
- Group by **Today / Yesterday / Earlier** with `text-[10px] uppercase tracking-[0.06em]` headers.

### 1.6 Login — [frontend/src/app/pages/Login.tsx](../frontend/src/app/pages/Login.tsx)
Full rewrite. Split-screen `grid lg:grid-cols-2 bg-background`. **No CL badge anywhere.**
- **Left (`hidden lg:flex p-12 bg-foreground text-background`):** wordmark top, large quote/value-prop centered (`text-[28px] font-semibold leading-[1.15] tracking-[-0.02em]`), version line bottom, faint dotted grid background at `opacity-[0.04]`.
- **Right:** heading "Sign in" `text-[20px] font-semibold tracking-[-0.02em]`, sub `text-[13px] text-muted-foreground`, form `space-y-3 mt-8`, submit `h-9 w-full`, footer link `text-[11px]`.
- Delete all `#1A2B4A`, `#2563EB`, `#1D4ED8` inline hexes.

### 1.7 Core primitives (minimal tweaks — tokens carry most of the change)
- [button.tsx](../frontend/src/app/components/ui/button.tsx): default size `h-8 px-3 text-[13px]`; `hover:bg-primary/90` → `hover:bg-primary-hover`; outline → `border-border bg-card hover:bg-secondary`.
- [card.tsx](../frontend/src/app/components/ui/card.tsx): `rounded-lg border border-border shadow-[0_1px_2px_rgba(10,14,26,0.04)]`, gap `4` not `6`, header/content padding `5` not `6`.
- [input.tsx](../frontend/src/app/components/ui/input.tsx): `h-8 text-[13px] bg-card border-border`, focus `ring-[2px] ring-primary/20`.
- [badge.tsx](../frontend/src/app/components/ui/badge.tsx): `px-1.5 h-5 text-[11px] font-medium rounded`. Add new `dot` variant.
- [table.tsx](../frontend/src/app/components/ui/table.tsx): `<TableHead>` `h-9 text-[11px] uppercase tracking-[0.04em] font-medium text-muted-foreground`; `<TableRow>` `border-b border-border hover:bg-secondary/40`; `<TableCell>` `px-3 py-2.5 text-[13px]`.
- [dialog.tsx](../frontend/src/app/components/ui/dialog.tsx): `rounded-lg border-border p-5`, max `sm:max-w-[440px]`.
- [sheet.tsx](../frontend/src/app/components/ui/sheet.tsx): header `px-5 h-12 border-b flex-row items-center`.

### 1.8 Shared atoms
- [AmountDisplay.tsx](../frontend/src/app/components/shared/AmountDisplay.tsx): drop hardcoded `text-[#1A2B4A]`. Add `align?: "right" | "left"` (default `right`) and `size?: "sm" | "md" | "lg" | "xl"` → `text-[12/13/15/22]px`. Always `font-mono tabular-nums`.
- [StatusBadge.tsx](../frontend/src/app/components/shared/StatusBadge.tsx): rewrite `STATUS_CONFIG` to consume the CSS vars. Pill `inline-flex items-center gap-1.5 px-1.5 h-5 rounded text-[11px] font-medium` with a 6px leading dot in the text color.

---

## Phase 2 — High-traffic pages

### 2.1 Producer Dashboard — [frontend/src/app/pages/producer/ProducerDashboard.tsx](../frontend/src/app/pages/producer/ProducerDashboard.tsx)
Strip the hero gradient, the rainbow PALETTE, and the bordered-left KPI cards.
- **KPI strip ([L268-321](../frontend/src/app/pages/producer/ProducerDashboard.tsx#L268-L321))** — `grid grid-cols-4 gap-3`. Each card: label `text-[11px] uppercase` → value `text-[28px] font-semibold font-mono tabular-nums tracking-[-0.02em]` → delta `+12.4% vs last week` in success/danger token color → **sparkline** via Recharts `<ResponsiveContainer height={28}><LineChart><Line stroke="var(--primary)" strokeWidth={1.5} dot={false}/></LineChart></ResponsiveContainer>`.
- **Status pipeline ([L539-580](../frontend/src/app/pages/producer/ProducerDashboard.tsx#L539-L580))** — horizontal 5-column strip with `border-r border-border` separators. Counts stay monochrome (`text-foreground`); status color appears only as the leading 4px dot.
- **Project rows (replaces Production Health table [L436-537](../frontend/src/app/pages/producer/ProducerDashboard.tsx#L436-L537))** — borderless surface with `grid grid-cols-[minmax(0,1fr)_120px_120px_180px_80px] h-12 px-4 border-b border-border hover:bg-secondary/40`. Name `text-[13px] font-medium` + code `text-[11px] text-muted-foreground font-mono`. Budget/spent right-aligned. Burn-rate bar 4px high using `budgetTone` helper for color. Trailing `<ChevronRight size={14} />`.
- **Daily activity feed (replaces Daily Spend Explorer [L323-433](../frontend/src/app/pages/producer/ProducerDashboard.tsx#L323-L433))** — right-rail card 1/3 width. Per-row: 20px department-initial avatar + vendor/category + timestamp/project + right-aligned `<AmountDisplay size="sm" />`.

### 2.2 Cashier / Accountant / EP pages
- [CashierProjectPicker.tsx](../frontend/src/app/pages/cashier/CashierProjectPicker.tsx) + [CashierExpenseSheet.tsx](../frontend/src/app/pages/cashier/CashierExpenseSheet.tsx) + [SpreadsheetEntryGrid.tsx](../frontend/src/app/pages/cashier/SpreadsheetEntryGrid.tsx)
- [AccountantProjectDashboard.tsx](../frontend/src/app/pages/accountant/AccountantProjectDashboard.tsx) + [AccountantProjectSheet.tsx](../frontend/src/app/pages/accountant/AccountantProjectSheet.tsx) + [AccountantEntryReview.tsx](../frontend/src/app/pages/accountant/AccountantEntryReview.tsx)
- [EPExpenseSheet.tsx](../frontend/src/app/pages/ep/EPExpenseSheet.tsx)

Apply consistent patterns across all: small UI text, monochrome KPI cards, status badges via the new component, JetBrains Mono for all currency cells, sweep hardcoded hex → tokens.

### 2.3 Shared list/grid components
- [ExpenseSheetTable.tsx](../frontend/src/app/components/shared/ExpenseSheetTable.tsx) — sticky `<thead>` (`sticky top-0 z-10 bg-card`), `h-8` header cells in uppercase `text-[11px]`, day-group header `bg-secondary/40 h-9`, numeric cells right-aligned via `<AmountDisplay align="right" size="sm" />`, per-row actions collapsed into a `<DropdownMenu>` revealed on `group-hover`.
- [ProjectCardGrid.tsx](../frontend/src/app/components/shared/ProjectCardGrid.tsx) — replace hardcoded hex with tokens, name `text-[14px] font-semibold` + code `text-[11px] font-mono`, burn bar `h-1 rounded-full bg-secondary` with tone-colored fill, spent amount in `text-[20px] font-mono tabular-nums`.

### 2.4 Chart theming utility (new)
Create `frontend/src/app/components/shared/ChartTheme.tsx` exporting a `chartTokens` object with XAxis tick style, CartesianGrid stroke, and Tooltip contentStyle, all reading CSS vars. Apply uniformly to every Recharts chart in the codebase. Bar fills use `fill="var(--chart-1)"`, etc.

---

## Phase 3 — Long-tail

- [AdminConsole.tsx](../frontend/src/app/pages/admin/AdminConsole.tsx) — table styling, dialog padding, tab pills.
- [pages/shared/](../frontend/src/app/pages/shared/) — BudgetBreakdown, PaymentBatches, MovieBudget, DailySheetViewer, EntryDetail, InventoryView, AssetsPage.
- [components/shared/](../frontend/src/app/components/shared/) — AuditTrail, DateTimeline, EditableSheet, AddColumnDialog.
- **Polish:** unified empty-state component, refreshed skeleton loaders, consistent Recharts theming.

---

## Reuse (keep, do not duplicate)

- `formatINR`, `formatDate`, `formatDateTime`, `formatDateForApi`, `formatEntryNumber`, `todayISO` from [frontend/src/app/lib/formatters.ts](../frontend/src/app/lib/formatters.ts).
- `budgetTone`, `budgetTonePct`, `TONE_BG`, `TONE_TEXT`, `TONE_BAR` — keep call sites, rewrite the constant maps to point at new tokens (`bg-warning/10 text-warning border-warning/20`).
- `cn` from [components/ui/utils.ts](../frontend/src/app/components/ui/utils.ts).
- All 48 shadcn primitives untouched except the 7 listed in 1.7.
- `useAuth`, `useNotifications`, `api`, `ROLE_LABELS` — unchanged.

## Verification

1. `cd frontend && npm run dev`, load `http://localhost:3000/login`. DevTools Network → confirm no `fonts.googleapis.com` request. Computed `body` font-family resolves to a next/font Manrope hash.
2. Sign in as each role (admin / producer / executive_producer / cashier / accountant) — walk every left-nav item. Confirm: no CL badge, 2px blue active marker, hover `bg-secondary`.
3. Toggle `<html className="dark">` via DevTools — cards/sidebar invert without color regression.
4. Producer dashboard: monochrome KPI cards show sparklines; status pipeline counts are monochrome; project rows have no rainbow palette.
5. ExpenseSheetTable at `/cashier/projects/:id/expenses`: scroll a long sheet — `<thead>` stays pinned. Hover a row — action menu fades in. Numbers right-aligned with tabular-nums (verify `font-feature-settings` in DevTools).
6. Lighthouse perf score should improve from baseline (no blocking external font CSS).
7. Spot-check shadcn primitives at `/admin`: Button, Input, Dialog, Sheet, DropdownMenu, Table, Badge render correctly. Run Axe DevTools for contrast.

## Risks

- **Hardcoded hex sprawl.** Many page-level components carry `#172B4D`, `#42526E`, `#6B778C`, `#F4F5F7`, `#2563EB`, `#E8F0FE`, `#DFE1E6` etc. inline. Tokens won't auto-update these. Phase 1 must end with a Grep sweep replacing the common offenders before Phase 2 layouts begin.
- **`--font-size: 13px` cascade.** Anywhere using `text-base` shrinks proportionally. Audit shadcn `<Input>`, `<Button>`, dialog headers — replace with explicit `text-[13px]`.
- **Card `gap-6` → `gap-4`** may tighten dense forms more than intended. Visually inspect AdminConsole and any multi-section Card body.
- **`AmountDisplay` default `align="right"`** is safe only if every left-aligned use site explicitly passes `align="left"` (sidebar user block, hero KPI labels).
- **Recharts theming** doesn't pick up CSS via Tailwind classes — every `<Bar>`, `<Line>`, `<XAxis>`, `<Tooltip>` needs explicit inline-style props from `chartTokens` (2.4). Risk of inconsistent chart colors until ChartTheme is fully adopted.
- **Dark mode**: existing `.dark` uses oklch, new uses hex. Confirm `next-themes` toggle still works after rewrite.
