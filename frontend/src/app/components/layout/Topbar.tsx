import { useState } from "react";
import { Bell } from "lucide-react";
import { useNotifications } from "@/app/hooks/useNotifications";
import { NotificationPanel } from "@/app/components/layout/NotificationPanel";

export function Topbar() {
  const { unreadCount } = useNotifications();
  const [open, setOpen] = useState(false);

  return (
    <>
      <header className="h-12 bg-white border-b border-[#DFE1E6] flex items-center justify-end px-5 flex-shrink-0">
        <button
          onClick={() => setOpen(true)}
          className="relative p-1.5 rounded-lg hover:bg-[#F4F5F7] text-[#42526E] transition-colors"
        >
          <Bell size={18} />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-red-500 text-white text-[9px] rounded-full flex items-center justify-center font-medium">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </header>
      <NotificationPanel open={open} onClose={() => setOpen(false)} />
    </>
  );
}
