"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Bell, Search, ChevronRight, KeyRound, LogOut, Sun, Moon, Menu } from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { useAuth } from "@/app/context/AuthContext";
import { useNotifications } from "@/app/hooks/useNotifications";
import { ROLE_LABELS, ROLE_HOME, type Role } from "@/app/lib/constants";
import { NotificationPanel } from "@/app/components/layout/NotificationPanel";
import { ChangePasswordDialog } from "@/app/components/layout/ChangePasswordDialog";
import { GlobalSearchDialog } from "@/app/components/search/GlobalSearchDialog";
import { fyLabelFromKey } from "@/app/lib/financialYear";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/app/components/ui/dropdown-menu";

const SEGMENT_LABELS: Record<string, string> = {
  producer: "Producer",
  accountant: "Accountant",
  "accounts-team": "Account's Team",
  audit: "Audit",
  "finance-controller": "Finance Controller",
  ceo: "CEO",
  ep: "Executive Producer",
  admin: "Admin",
  projects: "Projects",
  expenses: "New Payment Requisition",
  "pending-pr": "Pending PR",
  breakdown: "Budget Breakdown",
  budget: "Total Movie Budget",
  assets: "PR Sheets",
  inventory: "Inventory",
  entries: "Entry",
  sheet: "PR Sheet",
  inbox: "PR Inbox",
  "pr-inbox": "PR Inbox",
  dashboard: "Dashboard",
};

// URL first-segments that ARE real role landing routes. Anything else as a
// first segment (projects, entries, assets) is a role-less shared route with
// no standalone parent — its breadcrumb must point at the user's role home.
const ROLE_SEGMENTS = new Set(["producer", "accountant", "accounts-team", "ep", "admin", "audit", "finance-controller", "ceo"]);

function isDynamicSegment(seg: string): boolean {
  // Treat 24+ char ids, UUIDs, ISO-date strings, and numeric ids as dynamic.
  return (
    /^[0-9a-fA-F-]{24,}$/.test(seg) ||
    /^\d{4}-\d{2}-\d{2}/.test(seg) ||
    /^\d+$/.test(seg)
  );
}

interface Crumb {
  label: string;
  href: string;
}

function buildCrumbs(pathname: string, role: Role | undefined): Crumb[] {
  const parts = pathname.split("/").filter(Boolean);
  const crumbs: Crumb[] = [];
  let href = "";
  for (const part of parts) {
    href += `/${part}`;
    if (isDynamicSegment(part)) continue;
    const label = SEGMENT_LABELS[part] ?? part.charAt(0).toUpperCase() + part.slice(1);
    // The first crumb is the only one that links to a parent. On role-less
    // shared routes (/projects/…, /entries/…) the accumulated href (/projects)
    // isn't a real route — point it at the user's role home instead.
    const isFirst = crumbs.length === 0;
    const crumbHref =
      isFirst && !ROLE_SEGMENTS.has(part)
        ? (role ? ROLE_HOME[role] : "/")
        : href;
    crumbs.push({ label, href: crumbHref });
  }
  return crumbs;
}

interface TopbarProps {
  onToggleSidebar?: () => void;
}

export function Topbar({ onToggleSidebar }: TopbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { unreadCount } = useNotifications();
  const [panelOpen, setPanelOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // ⌘F / Ctrl+F global shortcut to open search. preventDefault is essential
  // here — it overrides the browser's native Find.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Build crumbs, then append the FY tile if `?fy=…` is set on a role landing page.
  const fyParam = searchParams.get("fy");
  const crumbs = useMemo(() => {
    const base = buildCrumbs(pathname ?? "/", user?.role);
    if (fyParam && base.length === 1) {
      base.push({
        label: fyLabelFromKey(fyParam),
        href: `${base[0].href}?fy=${fyParam}`,
      });
    }
    return base;
  }, [pathname, fyParam, user?.role]);

  const handleLogout = () => {
    logout();
    router.push("/login");
    toast.success("Signed out");
  };

  const initials = (user?.name ?? "?")
    .split(" ")
    .map((s) => s[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <>
      <header className="h-12 px-3 sm:px-5 border-b border-border bg-background flex items-center gap-2 flex-shrink-0">
        {/* Mobile hamburger */}
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="md:hidden h-7 w-7 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center flex-shrink-0"
            aria-label="Toggle menu"
          >
            <Menu size={16} strokeWidth={1.5} />
          </button>
        )}

        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 min-w-0 flex-1" aria-label="Breadcrumb">
          {crumbs.map((c, i) => {
            const isLast = i === crumbs.length - 1;
            // Only the first crumb links to a real route — buildCrumbs rewrites
            // its href to a guaranteed-navigable destination. Every middle
            // segment (e.g. /cashier/projects) is just a path prefix with no
            // page, so it must render as plain text, not a 404-ing link.
            const isLinkable = i === 0 && crumbs.length > 1;
            return (
              <div key={c.href} className="flex items-center gap-1.5 min-w-0">
                {i > 0 && (
                  <ChevronRight
                    size={12}
                    strokeWidth={1.5}
                    className="text-muted-foreground/60 flex-shrink-0"
                  />
                )}
                {isLinkable ? (
                  <Link
                    href={c.href}
                    className="text-[12px] text-muted-foreground hover:text-foreground transition-colors truncate"
                  >
                    {c.label}
                  </Link>
                ) : (
                  <span
                    className={
                      isLast
                        ? "text-[12px] text-foreground font-medium truncate"
                        : "text-[12px] text-muted-foreground truncate"
                    }
                  >
                    {c.label}
                  </span>
                )}
              </div>
            );
          })}
        </nav>

        {/* Right zone */}
        <div className="flex items-center gap-1">
          {/* Global search — opens dialog */}
          <button
            type="button"
            className="hidden md:flex h-7 px-2 rounded-md border border-border bg-card items-center gap-2 text-[12px] text-muted-foreground hover:border-border-strong transition-colors"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
          >
            <Search size={13} strokeWidth={1.5} />
            <span>Search…</span>
            <kbd className="ml-3 text-[10px] font-mono px-1 h-4 rounded bg-secondary text-muted-foreground border border-border flex items-center">
              ⌘F
            </kbd>
          </button>

          {/* Dark mode toggle */}
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="h-7 w-7 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center"
            aria-label="Toggle dark mode"
          >
            {theme === "dark" ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
          </button>

          {/* Notifications */}
          <button
            onClick={() => setPanelOpen(true)}
            className="relative h-7 w-7 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center"
            aria-label="Notifications"
          >
            <Bell size={14} strokeWidth={1.5} />
            {unreadCount > 0 && (
              <span
                aria-hidden
                className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary"
              />
            )}
          </button>

          {/* User menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="ml-1 h-6 w-6 rounded-md bg-foreground text-background text-[10px] font-semibold flex items-center justify-center hover:opacity-90 transition-opacity"
                aria-label="User menu"
              >
                {initials}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-56 bg-popover border-border"
            >
              <div className="px-2 py-2">
                <p className="text-[12px] font-medium text-foreground truncate">
                  {user?.name}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {user ? ROLE_LABELS[user.role] : ""}
                </p>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => setPwOpen(true)}
                className="text-[12px]"
              >
                <KeyRound size={13} strokeWidth={1.5} />
                Change password
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={handleLogout}
                className="text-[12px]"
              >
                <LogOut size={13} strokeWidth={1.5} />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <NotificationPanel open={panelOpen} onClose={() => setPanelOpen(false)} />
      <ChangePasswordDialog open={pwOpen} onOpenChange={setPwOpen} />
      <GlobalSearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
