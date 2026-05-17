import { useState } from "react";
import { NavLink } from "react-router";
import { useAuth } from "@/app/context/AuthContext";
import { ROLE_LABELS } from "@/app/lib/constants";
import {
  LayoutDashboard, Users, FileSpreadsheet, ClipboardCheck,
  FolderOpen, LogOut, Film, KeyRound,
} from "lucide-react";
import { cn } from "@/app/components/ui/utils";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { api } from "@/app/lib/api";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  end?: boolean;
}

export function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ current: "", next: "", confirm: "" });
  const [pwLoading, setPwLoading] = useState(false);

  const navItems: NavItem[] = (() => {
    switch (user?.role) {
      case "admin":
        return [{ to: "/admin", label: "Admin Console", icon: Users }];
      case "producer":
        return [{ to: "/producer", label: "Dashboard", icon: LayoutDashboard }];
      case "executive_producer":
        return [
          { to: "/ep", label: "Expense Sheet", icon: FileSpreadsheet },
          { to: "/assets", label: "Assets", icon: FolderOpen },
        ];
      case "cashier":
        return [
          { to: "/cashier", label: "Expense Sheet", icon: FileSpreadsheet },
          { to: "/assets", label: "Assets", icon: FolderOpen },
        ];
      case "accountant":
        return [
          { to: "/accountant", label: "Projects", icon: Film, end: true },
          { to: "/accountant/queue", label: "Review Queue", icon: ClipboardCheck },
          { to: "/accountant/expenses", label: "Expense Sheet", icon: FileSpreadsheet },
          { to: "/assets", label: "Assets", icon: FolderOpen },
        ];
      default:
        return [];
    }
  })();

  const handleLogout = () => {
    logout();
    navigate("/login");
    toast.success("Signed out");
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwForm.next !== pwForm.confirm) {
      toast.error("New passwords don't match");
      return;
    }
    if (pwForm.next.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    setPwLoading(true);
    try {
      await api.post("/auth/change-password", {
        current_password: pwForm.current,
        new_password: pwForm.next,
      });
      toast.success("Password changed successfully");
      setChangePwOpen(false);
      setPwForm({ current: "", next: "", confirm: "" });
    } catch (err: any) {
      toast.error(err.message || "Failed to change password");
    } finally {
      setPwLoading(false);
    }
  };

  return (
    <>
      <aside className="w-56 flex-shrink-0 bg-white border-r border-[#DFE1E6] flex flex-col h-full">
        {/* Brand */}
        <div className="px-4 py-5 border-b border-[#DFE1E6]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 bg-[#2563EB] rounded-md flex items-center justify-center flex-shrink-0">
              <span className="text-white font-bold text-xs">CL</span>
            </div>
            <span className="text-[#172B4D] font-semibold text-base tracking-tight">Cine Ledger</span>
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2 py-3 space-y-0.5">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors",
                  isActive
                    ? "bg-[#E8F0FE] text-[#0052CC] font-medium"
                    : "text-[#42526E] hover:bg-[#F4F5F7] hover:text-[#172B4D]"
                )
              }
            >
              <item.icon size={16} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* User + actions */}
        <div className="px-3 py-4 border-t border-[#DFE1E6]">
          <div className="flex items-center gap-2.5 mb-3 px-1">
            <div className="w-8 h-8 rounded-full bg-[#2563EB] flex items-center justify-center text-white text-xs font-semibold flex-shrink-0">
              {user?.name?.[0]?.toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-[#172B4D] text-xs font-semibold truncate">{user?.name}</p>
              <p className="text-[#6B778C] text-xs truncate">
                {user ? ROLE_LABELS[user.role] : ""}
              </p>
            </div>
          </div>
          <button
            onClick={() => setChangePwOpen(true)}
            className="flex items-center gap-2 w-full px-3 py-1.5 rounded-lg text-[#42526E] hover:text-[#172B4D] hover:bg-[#F4F5F7] text-xs transition-colors mb-0.5"
          >
            <KeyRound size={13} />
            Change password
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 w-full px-3 py-1.5 rounded-lg text-[#42526E] hover:text-[#172B4D] hover:bg-[#F4F5F7] text-xs transition-colors"
          >
            <LogOut size={13} />
            Sign out
          </button>
        </div>
      </aside>

      {/* Change Password Dialog */}
      <Dialog open={changePwOpen} onOpenChange={(o) => { setChangePwOpen(o); if (!o) setPwForm({ current: "", next: "", confirm: "" }); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Change Password</DialogTitle></DialogHeader>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Current Password</Label>
              <Input type="password" value={pwForm.current}
                onChange={(e) => setPwForm((f) => ({ ...f, current: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label>New Password</Label>
              <Input type="password" value={pwForm.next}
                onChange={(e) => setPwForm((f) => ({ ...f, next: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label>Confirm New Password</Label>
              <Input type="password" value={pwForm.confirm}
                onChange={(e) => setPwForm((f) => ({ ...f, confirm: e.target.value }))} required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setChangePwOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={pwLoading} className="bg-[#2563EB] hover:bg-[#1D4ED8]">
                {pwLoading ? "Saving…" : "Update Password"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
