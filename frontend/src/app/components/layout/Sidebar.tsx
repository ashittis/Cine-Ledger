"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/app/context/AuthContext";
import { api } from "@/app/lib/api";
import {
  LayoutDashboard, Users, FileSpreadsheet,
  FolderOpen, Film, ChevronLeft, Package, Wallet, Layers, ClipboardList,
  CalendarRange, Hourglass, Banknote, Inbox, BookUser,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/app/components/ui/utils";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** PR-inbox count, shown as a small pill next to the label. */
  badge?: number;
}

/** v4 Phase 6 — every chain role gets a live count of "PRs awaiting my
 * attention" rendered as a badge next to the PR Inbox sidebar link. The
 * count comes from /payment-requisitions/inbox/me/count, refreshed on a
 * 60s timer (cheap enough; sidebar is mounted once for the session). */
const CHAIN_ROLES = new Set([
  "accountant", "accounts_team", "executive_producer",
  "audit", "finance_controller", "ceo", "producer",
]);

function usePRInboxCount(userRole: string | undefined): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!userRole || !CHAIN_ROLES.has(userRole)) {
      setCount(null);
      return;
    }
    let cancelled = false;
    const fetchCount = () => {
      api.get<{ count: number }>("/payment-requisitions/inbox/me/count", { fresh: true })
        .then((d) => { if (!cancelled) setCount(d.count); })
        .catch(() => { if (!cancelled) setCount(null); });
    };
    fetchCount();
    const id = window.setInterval(fetchCount, 60_000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [userRole]);
  return count;
}

interface NavGroup {
  /** Empty string renders no header — used for single-item or "ungrouped" lists. */
  label: string;
  items: NavItem[];
}

/** Sidebar shape: an optional back-affordance at the top (e.g. "← All
 * Projects") plus zero-or-more semantic groups of links below. Keeping
 * the back-link separate from the groups lets it carry its own visual
 * weight (caret, slightly muted) so it reads as "leave this project"
 * instead of another nav row. */
interface SidebarModel {
  backLink?: NavItem;
  groups: NavGroup[];
}

function buildModel(
  pathname: string,
  userRole: string | undefined,
): SidebarModel {
  // Inside a project — the only nav surface complex enough to need groups.
  // After v4 rename: per-project roles with project-scoped URLs are the new
  // `accountant` (was cashier) and `accounts-team` (was accountant).
  const inProject = pathname.match(/^\/(accountant|accounts-team|producer|ep|audit|finance-controller|ceo)\/projects\/([^/]+)/);
  if (inProject) {
    const roleSeg = inProject[1];
    const base = `/${roleSeg}/projects/${inProject[2]}`;
    const backLink: NavItem = {
      to: `/${roleSeg}`, label: "All Projects", icon: ChevronLeft, end: true,
    };

    // Chain reviewer roles (EP / audit) review PRs project-by-project
    // — inside a project they only get the PR Inbox. CEO + Financial Controller
    // get the full accountant-style surface below, but view-only (see isViewer).
    // Producer uses the top-level /producer/pr-inbox flow (movie selector) instead.
    const CHAIN_SEGS = new Set(["ep", "audit"]);
    if (CHAIN_SEGS.has(roleSeg)) {
      return {
        backLink,
        groups: [
          { label: "", items: [
            { to: `${base}/inbox`, label: "PR Inbox", icon: Inbox },
          ] },
        ],
      };
    }

    // PLAN — set up before the shoot starts.
    const planItems: NavItem[] = [
      { to: `${base}/budget`, label: "Total Movie Budget", icon: Wallet },
      { to: `${base}/movie-budget`, label: "Movie Budget", icon: ClipboardList },
      { to: `${base}/daily-budget`, label: "Shoot Schedules", icon: CalendarRange },
    ];

    // REGISTRATIONS — vendor + inventory registries (shown first).
    const registrationItems: NavItem[] = [
      { to: `${base}/vendors`, label: "Vendor Registration", icon: BookUser },
      { to: `${base}/inventory`, label: "Inventory", icon: Package },
    ];

    // EXECUTE + TRACK differ per role because the default landing page
    // (the `base` URL) opens a different surface for each role:
    //   - accounts-team lands on Expense Sheet (their daily review surface)
    //   - accountant   lands on Budget Breakdown (their read-only summary)
    // Preserve that behaviour by routing each role's `base` link through
    // the matching group.
    const isAccountsTeam = roleSeg === "accounts-team";
    // CEO / Financial Controller see the same screens but purely as viewers:
    // no "New Payment Requisition" create action, and their project landing is
    // the PR Inbox (not Budget Breakdown), so Budget Breakdown links explicitly.
    const isViewer = roleSeg === "ceo" || roleSeg === "finance-controller";
    // PR Inbox link stays inside the project so the project sidebar persists
    // (a project-scoped route under .../projects/[id]/inbox renders the same
    // inbox filtered to this project). A global ?project_id link would drop the
    // user back to the bare cross-project nav.
    const prInboxHref = `${base}/inbox`;
    const executeItems: NavItem[] = isViewer
      ? [
          { to: prInboxHref, label: "PR Inbox", icon: Inbox },
          { to: `${base}/pending-pr`, label: "Pending PR", icon: Hourglass },
          { to: `${base}/assets`, label: "PR Sheets", icon: FolderOpen },
        ]
      : isAccountsTeam
      ? [
          { to: base, label: "New Payment Requisition", icon: FileSpreadsheet, end: true },
          { to: prInboxHref, label: "PR Inbox", icon: Inbox },
          { to: `${base}/pending-pr`, label: "Pending PR", icon: Hourglass },
          { to: `${base}/assets`, label: "PR Sheets", icon: FolderOpen },
        ]
      : [
          { to: `${base}/expenses`, label: "New Payment Requisition", icon: FileSpreadsheet },
          { to: prInboxHref, label: "PR Inbox", icon: Inbox },
          { to: `${base}/pending-pr`, label: "Pending PR", icon: Hourglass },
          { to: `${base}/assets`, label: "PR Sheets", icon: FolderOpen },
        ];

    const trackItems: NavItem[] = (isAccountsTeam || isViewer)
      ? [
          { to: `${base}/breakdown`, label: "Budget Breakdown", icon: Layers },
        ]
      : [
          { to: base, label: "Budget Breakdown", icon: Layers, end: true },
        ];

    // CASH — Plane B. Visually separated from EXECUTE (which carries the PR
    // workflow on Plane A) so the cashier↔accountant float ledger is its own
    // surface, not buried in the requisition stack.
    const cashItems: NavItem[] = [
      { to: `${base}/cash-ledger`, label: "Cash Ledger", icon: Banknote },
      // Head-office expense tracking — Account's Team only.
      ...(isAccountsTeam
        ? [{ to: `${base}/ho-cash-ledger`, label: "H/O Cash Ledger", icon: Banknote }]
        : []),
    ];

    return {
      backLink,
      groups: [
        { label: "REGISTRATIONS", items: registrationItems },
        { label: "EXECUTE", items: executeItems },
        { label: "CASH", items: cashItems },
        { label: "TRACK", items: trackItems },
        { label: "PLAN", items: planItems },
      ],
    };
  }

  // Outside-a-project nav. Roles here have ≤2 items each so no grouping
  // is needed — render as a single ungrouped block.
  let items: NavItem[] = [];
  switch (userRole) {
    case "admin":
      items = [{ to: "/admin", label: "Admin Console", icon: Users }];
      break;
    // Every PR-reviewing role now works project-by-project: the top-level nav
    // lists Projects (or the producer Dashboard) and the PR Inbox lives inside
    // each project (see the in-project model above). No cross-project inbox.
    case "producer":
      items = [
        { to: "/producer/budget-breakdown", label: "Budget Breakdown", icon: Layers },
        { to: "/producer/pr-inbox", label: "PR Inbox", icon: Inbox },
        { to: "/producer", label: "Dashboard", icon: LayoutDashboard, end: true },
      ];
      break;
    case "executive_producer":
      items = [
        { to: "/ep", label: "Projects", icon: Film, end: true },
      ];
      break;
    case "accountant":
      items = [
        { to: "/accountant", label: "Projects", icon: Film, end: true },
      ];
      break;
    case "accounts_team":
      items = [
        { to: "/accounts-team", label: "Projects", icon: Film, end: true },
      ];
      break;
    case "audit":
      items = [{ to: "/audit", label: "Projects", icon: Film, end: true }];
      break;
    case "finance_controller":
      items = [{ to: "/finance-controller", label: "Projects", icon: Film, end: true }];
      break;
    case "ceo":
      items = [{ to: "/ceo", label: "Projects", icon: Film, end: true }];
      break;
    default:
      items = [];
  }
  return { groups: [{ label: "", items }] };
}

/** Labels of nav items that should carry the PR-inbox count badge. The
 * audit/FC/CEO landing pages are themselves the inbox, so their "PR Inbox"
 * label triggers the badge too. */
const PR_INBOX_LABELS = new Set(["PR Inbox", "PR Approvals"]);

interface SidebarProps {
  open?: boolean;
  onClose?: () => void;
}

export function Sidebar({ open = false, onClose }: SidebarProps) {
  const { user } = useAuth();
  const pathname = usePathname();
  const model = buildModel(pathname, user?.role);
  const prInboxCount = usePRInboxCount(user?.role);

  // Stamp the badge onto every PR-inbox-shaped nav item (works for the
  // outside-project nav AND the in-project EXECUTE group). Skipped when the
  // current user isn't a chain role (count is null → no badge anywhere).
  if (prInboxCount !== null && prInboxCount > 0) {
    for (const group of model.groups) {
      for (const item of group.items) {
        if (PR_INBOX_LABELS.has(item.label)) {
          item.badge = prInboxCount;
        }
      }
    }
  }

  const HOME_BY_ROLE: Record<string, string> = {
    admin: "/admin",
    producer: "/producer",
    executive_producer: "/ep",
    accountant: "/accountant",
    accounts_team: "/accounts-team",
    audit: "/audit",
    finance_controller: "/finance-controller",
    ceo: "/ceo",
  };
  const homeHref = user?.role ? HOME_BY_ROLE[user.role] ?? "/" : "/";

  return (
    <aside className={cn(
      "w-[220px] flex-shrink-0 bg-sidebar border-r border-sidebar-border flex flex-col h-full",
      "fixed inset-y-0 left-0 z-40 md:relative md:z-auto",
      open ? "flex" : "hidden md:flex",
    )}
    onClick={(e) => {
      // Close on nav-link clicks on mobile
      const target = e.target as HTMLElement;
      if (target.closest("a") && onClose) onClose();
    }}
    >
      {/* Brand — pure wordmark, no badge */}
      <Link
        href={homeHref}
        className="px-4 h-14 flex items-center gap-2 border-b border-sidebar-border hover:bg-sidebar-accent/60 transition-colors group"
        aria-label="Go to home"
      >
        <span className="font-semibold text-[15px] tracking-[-0.02em] text-foreground group-hover:font-bold transition-all">
          Cine Ledger
        </span>
      </Link>

      {/* Nav */}
      <nav className="flex-1 px-2 py-2 overflow-y-auto">
        {model.backLink && (
          <>
            <SidebarLink item={model.backLink} pathname={pathname} muted />
            {/* Hairline between back-link and content groups */}
            <div className="border-t border-sidebar-border/40 mt-2 pt-2" />
          </>
        )}

        {model.groups.map((group, gi) => (
          <div key={group.label || `g-${gi}`} className={gi === 0 && !group.label ? "" : "mt-3"}>
            {group.label && (
              <p className="text-[10px] uppercase tracking-[0.08em] text-emerald-600 font-semibold px-2 mb-1 select-none">
                {group.label}
              </p>
            )}
            <div className="space-y-px">
              {group.items.map((item) => (
                <SidebarLink key={item.to} item={item} pathname={pathname} />
              ))}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
}

/** One nav row. Active state is a left rail + slightly stronger fg.
 * `muted` is used for the back-link to make it visually subordinate
 * to the content nav below. */
function SidebarLink({
  item, pathname, muted = false,
}: {
  item: NavItem;
  pathname: string;
  muted?: boolean;
}) {
  const isActive = item.end ? pathname === item.to : pathname.startsWith(item.to);
  return (
    <Link
      href={item.to}
      className={cn(
        "relative flex items-center gap-2 px-2 h-8 rounded-md text-[13px] transition-colors",
        isActive
          ? "bg-sidebar-accent text-foreground font-medium"
          : muted
            ? "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
            : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground",
      )}
    >
      {isActive && (
        <span
          aria-hidden
          className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-primary"
        />
      )}
      <item.icon size={14} strokeWidth={1.5} className={cn("flex-shrink-0", !muted && "text-primary")} />
      <span className="truncate flex-1">{item.label}</span>
      {item.badge !== undefined && item.badge > 0 && (
        <span
          aria-label={`${item.badge} pending`}
          className="ml-auto rounded-full bg-primary text-primary-foreground text-[10px] font-medium px-1.5 min-w-[18px] h-[18px] inline-flex items-center justify-center tabular-nums"
        >
          {item.badge > 99 ? "99+" : item.badge}
        </span>
      )}
    </Link>
  );
}
