"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/app/components/ui/sheet";
import { Button } from "@/app/components/ui/button";
import { Badge } from "@/app/components/ui/badge";
import { api } from "@/app/lib/api";
import { formatDateTime } from "@/app/lib/formatters";
import { useNotifications } from "@/app/hooks/useNotifications";
import { useAuth } from "@/app/context/AuthContext";
import { roleSegFor } from "@/app/lib/constants";

interface Notification {
  id: string;
  type: string;
  message: string;
  is_read: boolean;
  entry_id: string | null;
  pr_id: string | null;
  created_at: string;
}

type Bucket = "Today" | "Yesterday" | "Earlier";

function bucketOf(iso: string): Bucket {
  const created = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const t = created.getTime();
  if (t >= startOfToday) return "Today";
  if (t >= startOfYesterday) return "Yesterday";
  return "Earlier";
}

export function NotificationPanel({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const { markAllRead } = useNotifications();
  const [notifications, setNotifications] = useState<Notification[]>([]);

  useEffect(() => {
    if (!open) return;
    api.get<Notification[]>("/notifications").then(setNotifications).catch(() => {});
  }, [open]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const grouped = useMemo(() => {
    const buckets: Record<Bucket, Notification[]> = { Today: [], Yesterday: [], Earlier: [] };
    for (const n of notifications) buckets[bucketOf(n.created_at)].push(n);
    return buckets;
  }, [notifications]);

  const handleClick = async (n: Notification) => {
    if (!n.is_read) {
      await api.patch(`/notifications/${n.id}/read`).catch(() => {});
      setNotifications((prev) =>
        prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x))
      );
    }
    // PR-* notifications take priority — they're the v4 chain-coordination
    // events the recipient cares about most.
    if (n.pr_id) {
      onClose();
      const roleSeg = roleSegFor(user?.role);
      router.push(`/${roleSeg}/pr/${n.pr_id}`);
      return;
    }
    if (n.entry_id) {
      onClose();
      router.push(`/entries/${n.entry_id}`);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent side="right" className="w-[380px] sm:max-w-[380px] p-0 flex flex-col">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            Notifications
            {unreadCount > 0 && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px] font-mono tabular-nums">
                {unreadCount}
              </Badge>
            )}
          </SheetTitle>
          {notifications.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto text-[11px] text-muted-foreground hover:text-foreground"
              onClick={async () => {
                await markAllRead();
                setNotifications([]);
              }}
            >
              Mark all read
            </Button>
          )}
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-muted-foreground">
              <Bell size={18} strokeWidth={1.5} />
              <p className="text-[12px]">No notifications</p>
            </div>
          ) : (
            (["Today", "Yesterday", "Earlier"] as const).map((bucket) => {
              const items = grouped[bucket];
              if (items.length === 0) return null;
              return (
                <div key={bucket}>
                  <div className="px-5 pt-4 pb-2 text-[10px] uppercase tracking-[0.06em] text-muted-foreground font-medium">
                    {bucket}
                  </div>
                  {items.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => handleClick(n)}
                      className="w-full text-left px-5 py-3 border-b border-border hover:bg-secondary/50 transition-colors group"
                    >
                      <div className="flex items-start gap-2">
                        {!n.is_read ? (
                          <span
                            aria-hidden
                            className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0"
                          />
                        ) : (
                          <span aria-hidden className="w-1.5 flex-shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={
                              !n.is_read
                                ? "text-[13px] leading-[1.45] text-foreground font-medium"
                                : "text-[13px] leading-[1.45] text-muted-foreground"
                            }
                          >
                            {n.message}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-1 font-mono tabular-nums">
                            {formatDateTime(n.created_at)}
                          </p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
