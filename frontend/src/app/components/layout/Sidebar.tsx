"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/app/context/AuthContext";
import {
  LayoutDashboard, Users, FileSpreadsheet,
  FolderOpen, Film, ChevronLeft, Package, Wallet, Layers, ClipboardList,
  CalendarRange, Hourglass,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/app/components/ui/utils";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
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
  const inProject = pathname.match(/^\/(cashier|accountant)\/projects\/([^/]+)/);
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
    ];

    // EXECUTE + TRACK differ per role because the default landing page
    // (the `base` URL) opens a different surface for each role:
    //   - accountant lands on Expense Sheet (their daily review surface)
    //   - cashier lands on Budget Breakdown (their read-only summary)
    // Preserve that behaviour by routing each role's `base` link through
    // the matching group.
    const executeItems: NavItem[] = roleSeg === "accountant"
      ? [
          { to: base, label: "New Payment Requisition", icon: FileSpreadsheet, end: true },
          { to: `${base}/pending-pr`, label: "Pending PR", icon: Hourglass },
          { to: `${base}/assets`, label: "PR Sheets", icon: FolderOpen },
        ]
      : [
          { to: `${base}/expenses`, label: "New Payment Requisition", icon: FileSpreadsheet },
          { to: `${base}/pending-pr`, label: "Pending PR", icon: Hourglass },
          { to: `${base}/assets`, label: "PR Sheets", icon: FolderOpen },
        ];

    const trackItems: NavItem[] = roleSeg === "accountant"
      ? [
          { to: `${base}/breakdown`, label: "Budget Breakdown", icon: Layers },
          { to: `${base}/inventory`, label: "Inventory", icon: Package },
        ]
      : [
          { to: base, label: "Budget Breakdown", icon: Layers, end: true },
          { to: `${base}/inventory`, label: "Inventory", icon: Package },
        ];

    return {
      backLink,
      groups: [
        { label: "PLAN", items: planItems },
        { label: "EXECUTE", items: executeItems },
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
      items = [{ to: "/producer", label: "Dashboard", icon: LayoutDashboard }];
      break;
    case "executive_producer":
      items = [
        // EP sees the cross-project entries dashboard (read-only review);
        // the "New" prefix is reserved for the per-project create surface.
        { to: "/ep", label: "Payment Requisitions", icon: FileSpreadsheet },
        { to: "/assets", label: "Assets", icon: FolderOpen },
      ];
      break;
    case "cashier":
    case "accountant":
      items = [{ to: `/${userRole}`, label: "Projects", icon: Film, end: true }];
      break;
    default:
      items = [];
  }
  return { groups: [{ label: "", items }] };
}

export function Sidebar() {
  const { user } = useAuth();
  const pathname = usePathname();
  const model = buildModel(pathname, user?.role);

  const HOME_BY_ROLE: Record<string, string> = {
    admin: "/admin",
    producer: "/producer",
    executive_producer: "/ep",
    cashier: "/cashier",
    accountant: "/accountant",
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
      <span className="truncate">{item.label}</span>
    </Link>
  );
}
