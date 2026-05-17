import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/app/components/ui/sheet";
import { api } from "@/app/lib/api";
import { formatDateTime } from "@/app/lib/formatters";
import { useNotifications } from "@/app/hooks/useNotifications";
import { Bell } from "lucide-react";
import { Button } from "@/app/components/ui/button";

interface Notification {
  id: string;
  type: string;
  message: string;
  is_read: boolean;
  entry_id: string | null;
  created_at: string;
}

export function NotificationPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { markAllRead } = useNotifications();
  const [notifications, setNotifications] = useState<Notification[]>([]);

  useEffect(() => {
    if (!open) return;
    api.get<Notification[]>("/notifications").then(setNotifications).catch(() => {});
  }, [open]);

  const handleClick = async (n: Notification) => {
    await api.patch(`/notifications/${n.id}/read`).catch(() => {});
    setNotifications((prev) => prev.map((x) => x.id === n.id ? { ...x, is_read: true } : x));
    if (n.entry_id) {
      onClose();
      navigate(`/entries/${n.entry_id}`);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent side="right" className="w-80 p-0 flex flex-col">
        <SheetHeader className="px-4 py-3 border-b flex flex-row items-center justify-between">
          <SheetTitle className="text-sm font-semibold text-[#1A2B4A]">Notifications</SheetTitle>
          {notifications.some((n) => !n.is_read) && (
            <Button variant="ghost" size="sm" className="text-xs h-7" onClick={() => {
              markAllRead();
              setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
            }}>
              Mark all read
            </Button>
          )}
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-gray-400">
              <Bell size={24} />
              <p className="text-sm">No notifications</p>
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                onClick={() => handleClick(n)}
                className={`w-full text-left px-4 py-3 border-b hover:bg-gray-50 transition-colors ${
                  !n.is_read ? "bg-blue-50/50" : ""
                }`}
              >
                <p className={`text-sm leading-snug ${!n.is_read ? "font-medium text-[#1A2B4A]" : "text-gray-600"}`}>
                  {n.message}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">{formatDateTime(n.created_at)}</p>
              </button>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
