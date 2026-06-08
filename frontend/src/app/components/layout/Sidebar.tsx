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
  const inProject = pathname.match(/^\/(accountant|accounts-team)\/projects\/([^/]+)/);
  if (inProject) {
    const roleSeg = inProject[1];
    const base = `/${roleSeg}/projects/${inProject[2]}`;
    const backLink: NavItem = {
      to: `/${roleSeg}`, label: "All Projects", icon: ChevronLeft, end: true,
    };

    // PLAN — set up before the shoot starts.
    const planItems: NavItem[] = [
      { to: `${base}/budget`, label: "Total Movie Budget", icon: Wallet },
      { to: `${base}/movie-budget`, label: "Movie Budget", icon: ClipboardList },
      { to: `${base}/daily-budget`, label: "Shoot Schedules", icon: CalendarRange },
      { to: `${base}/vendors`, label: "Vendor Registration", icon: BookUser },
    ];

    // EXECUTE + TRACK differ per role because the default landing page
    // (the `base` URL) opens a different surface for each role:
    //   - accounts-team lands on Expense Sheet (their daily review surface)
    //   - accountant   lands on Budget Breakdown (their read-only summary)
    // Preserve that behaviour by routing each role's `base` link through
    // the matching group.
    const isAccountsTeam = roleSeg === "accounts-team";
    // PR Inbox link stays inside the project so the project sidebar persists
    // (a project-scoped route under .../projects/[id]/inbox renders the same
    // inbox filtered to this project). A global ?project_id link would drop the
    // user back to the bare cross-project nav.
    const prInboxHref = `${base}/inbox`;
    const executeItems: NavItem[] = isAccountsTeam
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

    const trackItems: NavItem[] = isAccountsTeam
      ? [
          { to: `${base}/breakdown`, label: "Budget Breakdown", icon: Layers },
          { to: `${base}/inventory`, label: "Inventory", icon: Package },
        ]
      : [
          { to: base, label: "Budget Breakdown", icon: Layers, end: true },
          { to: `${base}/inventory`, label: "Inventory", icon: Package },
        ];

    // CASH — Plane B. Visually separated from EXECUTE (which carries the PR
    // workflow on Plane A) so the cashier↔accountant float ledger is its own
    // surface, not buried in the requisition stack.
    const cashItems: NavItem[] = [
      { to: `${base}/cash-ledger`, label: "Cash Ledger", icon: Banknote },
    ];

    return {
      backLink,
      groups: [
        { label: "PLAN", items: planItems },
        { label: "EXECUTE", items: executeItems },
        { label: "CASH", items: cashItems },
        { label: "TRACK", items: trackItems },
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
    case "producer":
      items = [
        { to: "/producer", label: "Dashboard", icon: LayoutDashboard, end: true },
        { to: "/producer/inbox", label: "PR Approvals", icon: Inbox },
      ];
      break;
    case "executive_producer":
      items = [
        // EP sees the cross-project entries dashboard (read-only review);
        // the "New" prefix is reserved for the per-project create surface.
        { to: "/ep", label: "Payment Requisitions", icon: FileSpreadsheet, end: true },
        { to: "/ep/inbox", label: "PR Inbox", icon: Inbox },
        { to: "/assets", label: "Assets", icon: FolderOpen },
      ];
      break;
    case "accountant":
      items = [
        { to: "/accountant", label: "Projects", icon: Film, end: true },
        { to: "/accountant/inbox", label: "PR Inbox", icon: Inbox },
      ];
      break;
    case "accounts_team":
      // PRs are viewed inside a project only (project sidebar → PR Inbox), so
      // no cross-project PR Inbox at the top level.
      items = [
        { to: "/accounts-team", label: "Projects", icon: Film, end: true },
      ];
      break;
    case "audit":
      items = [{ to: "/audit", label: "PR Inbox", icon: FileSpreadsheet, end: true }];
      break;
    case "finance_controller":
      items = [{ to: "/finance-controller", label: "PR Inbox", icon: FileSpreadsheet, end: true }];
      break;
    case "ceo":
      items = [{ to: "/ceo", label: "PR Inbox", icon: FileSpreadsheet, end: true }];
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

export function Sidebar() {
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
    <aside className="w-[220px] flex-shrink-0 bg-sidebar border-r border-sidebar-border flex flex-col h-full">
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
              <p className="text-[10px] uppercase tracking-[0.08em] text-muted-foreground/70 px-2 mb-1 select-none">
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
      <item.icon size={14} strokeWidth={1.5} className="flex-shrink-0" />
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
