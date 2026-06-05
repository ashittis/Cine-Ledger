"use client";

import { useEffect, useState } from "react";
import { api } from "@/app/lib/api";
import { ROLE_LABELS } from "@/app/lib/constants";
import type { Role } from "@/app/lib/constants";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/app/components/ui/dialog";
import { Switch } from "@/app/components/ui/switch";
import { toast } from "sonner";
import { UserPlus, Pencil, FolderPlus, Users, Folders, Trash2, Bookmark } from "lucide-react";
import { cn } from "@/app/components/ui/utils";
import { useConfirm } from "@/app/context/ConfirmDialog";
import { AdminTemplatesTab } from "@/app/pages/admin/AdminTemplatesTab";

interface User {
  id: string; name: string; email: string; role: Role;
  is_active: boolean; project_ids: string[];
  invite_status: "pending" | "accepted" | "rejected";
}
interface Project {
  id: string; name: string; code: string;
  budget_total: string; production_house_name: string;
  accountant_email: string; regulation_number: number; is_active: boolean;
}

const ROLE_BADGE: Record<Role, { bg: string; text: string }> = {
  admin: { bg: "var(--status-under-review-bg)", text: "var(--chart-5)" },
  producer: { bg: "var(--status-under-review-bg)", text: "var(--status-under-review-text)" },
  executive_producer: { bg: "var(--status-under-review-bg)", text: "var(--status-under-review-text)" },
  accountant: { bg: "var(--status-pending-bg)", text: "var(--status-pending-text)" },
  accounts_team: { bg: "var(--status-approved-bg)", text: "var(--status-approved-text)" },
  audit: { bg: "var(--status-under-review-bg)", text: "var(--status-under-review-text)" },
  finance_controller: { bg: "var(--status-approved-bg)", text: "var(--status-approved-text)" },
  ceo: { bg: "var(--status-approved-bg)", text: "var(--chart-5)" },
};

const INVITE_BADGE: Record<string, { bg: string; text: string; label: string }> = {
  pending: { bg: "var(--status-pending-bg)", text: "var(--status-pending-text)", label: "Pending" },
  accepted: { bg: "var(--status-approved-bg)", text: "var(--status-approved-text)", label: "Accepted" },
  rejected: { bg: "var(--status-flagged-bg)", text: "var(--status-flagged-text)", label: "Rejected" },
};

const fmtBudget = (v: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(v));

export function AdminConsole() {
  const confirm = useConfirm();
  const [tab, setTab] = useState<"users" | "projects" | "templates">("users");
  const [users, setUsers] = useState<User[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ name: "", email: "", role: "accountant" as Role });

  const [editUser, setEditUser] = useState<User | null>(null);

  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [projectForm, setProjectForm] = useState({ name: "", code: "", budget_total: "" });

  const [editProject, setEditProject] = useState<Project | null>(null);

  const [loading, setLoading] = useState(false);

  const reloadUsers = () => api.get<User[]>("/users").then(setUsers).catch(() => {});
  const reloadProjects = () => api.get<Project[]>("/projects").then(setProjects).catch(() => {});

  useEffect(() => {
    reloadUsers();
    reloadProjects();
  }, []);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/users/invite", inviteForm);
      toast.success("Invite sent — the user will receive an email with login credentials");
      setInviteOpen(false);
      setInviteForm({ name: "", email: "", role: "accountant" });
      reloadUsers();
    } catch (err: any) {
      toast.error(err.message || "Failed to send invite");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleActive = async (user: User) => {
    try {
      await api.patch(`/users/${user.id}`, { is_active: !user.is_active });
      toast.success(user.is_active ? "User deactivated" : "User activated");
      reloadUsers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDeleteUser = async (user: User) => {
    const ok = await confirm({
      title: `Delete ${user.name}?`,
      description: "This will permanently remove the user and revoke their access. This action cannot be undone.",
      confirmLabel: "Delete user",
    });
    if (!ok) return;
    try {
      await api.delete(`/users/${user.id}`);
      toast.success(`${user.name} deleted`);
      reloadUsers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleEditUser = async (e: React.FormEvent) => {
    if (!editUser) return;
    e.preventDefault();
    setLoading(true);
    try {
      await api.patch(`/users/${editUser.id}`, {
        name: editUser.name, role: editUser.role, project_ids: editUser.project_ids,
      });
      toast.success("User updated");
      setEditUser(null);
      reloadUsers();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/projects", projectForm);
      toast.success("Project created");
      setCreateProjectOpen(false);
      setProjectForm({ name: "", code: "", budget_total: "" });
      reloadProjects();
    } catch (err: any) {
      toast.error(err.message || "Failed to create project");
    } finally {
      setLoading(false);
    }
  };

  const handleEditProject = async (e: React.FormEvent) => {
    if (!editProject) return;
    e.preventDefault();
    setLoading(true);
    try {
      await api.patch(`/projects/${editProject.id}`, {
        name: editProject.name,
        production_house_name: editProject.production_house_name,
        accountant_email: editProject.accountant_email,
        budget_total: editProject.budget_total,
        is_active: editProject.is_active,
      });
      toast.success("Project updated");
      setEditProject(null);
      reloadProjects();
    } catch (err: any) {
      toast.error(err.message || "Failed to update project");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 w-full">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <p className="text-[11px] uppercase tracking-[0.06em] text-muted-foreground font-medium">
            Administration
          </p>
          <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.02em] text-foreground">
            Admin Console
          </h1>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Manage projects, users and access
          </p>
        </div>
        {tab === "users" && (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus size={13} strokeWidth={1.5} /> Invite User
          </Button>
        )}
        {tab === "projects" && (
          <Button onClick={() => setCreateProjectOpen(true)}>
            <FolderPlus size={13} strokeWidth={1.5} /> New Project
          </Button>
        )}
      </div>

      {/* Tab bar */}
      <div className="flex gap-0 mb-4 border-b border-border">
        {([["users", Users, "Users"], ["projects", Folders, "Projects"], ["templates", Bookmark, "Budget Templates"]] as const).map(([key, Icon, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              "flex items-center gap-1.5 px-3 h-9 text-[12px] font-medium border-b-2 -mb-px transition-colors",
              tab === key
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon size={13} strokeWidth={1.5} /> {label}
          </button>
        ))}
      </div>

      {/* USERS TAB */}
      {tab === "users" && (
        <div className="bg-card rounded-lg border border-border shadow-[0_1px_2px_rgba(10,14,26,0.04)] overflow-x-auto">
          <table className="w-full min-w-[700px]">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border">
                {["Name", "Email", "Role", "Projects", "Invite", "Active"].map((h) => (
                  <th key={h} className="text-left px-3 h-9 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-secondary/95 backdrop-blur">
                    {h}
                  </th>
                ))}
                <th className="text-right px-3 h-9 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-secondary/95 backdrop-blur">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const userProjects = projects.filter((p) => u.project_ids.includes(p.id));
                const inv = INVITE_BADGE[u.invite_status] ?? INVITE_BADGE.accepted;
                const role = ROLE_BADGE[u.role];
                return (
                  <tr key={u.id} className="border-b border-border last:border-b-0 hover:bg-secondary/30 group">
                    <td className="px-3 py-2.5 text-[13px] font-medium text-foreground">{u.name}</td>
                    <td className="px-3 py-2.5 text-[13px] text-muted-foreground">{u.email}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className="inline-flex items-center px-1.5 h-5 rounded text-[11px] font-medium"
                        style={{ backgroundColor: role.bg, color: role.text }}
                      >
                        {ROLE_LABELS[u.role]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-muted-foreground font-mono tabular-nums">
                      {userProjects.length ? userProjects.map((p) => p.code).join(", ") : "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className="inline-flex items-center px-1.5 h-5 rounded text-[11px] font-medium"
                        style={{ backgroundColor: inv.bg, color: inv.text }}
                      >
                        {inv.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <Switch checked={u.is_active} onCheckedChange={() => handleToggleActive(u)} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => setEditUser({ ...u })}
                          className="h-7 w-7 rounded hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center"
                          aria-label="Edit user"
                        >
                          <Pencil size={12} strokeWidth={1.5} />
                        </button>
                        <button
                          onClick={() => handleDeleteUser(u)}
                          className="h-7 w-7 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive flex items-center justify-center"
                          aria-label="Delete user"
                        >
                          <Trash2 size={12} strokeWidth={1.5} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-muted-foreground text-[12px]">
                    No users yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* PROJECTS TAB */}
      {tab === "projects" && (
        <div className="bg-card rounded-lg border border-border shadow-[0_1px_2px_rgba(10,14,26,0.04)] overflow-x-auto">
          <table className="w-full min-w-[500px]">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-border">
                {["Project", "Code", "Budget", "Active"].map((h) => (
                  <th key={h} className="text-left px-3 h-9 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-secondary/95 backdrop-blur">
                    {h}
                  </th>
                ))}
                <th className="text-right px-3 h-9 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-secondary/95 backdrop-blur">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} className="border-b border-border last:border-b-0 hover:bg-secondary/30 group">
                  <td className="px-3 py-2.5 text-[13px] font-medium text-foreground">{p.name}</td>
                  <td className="px-3 py-2.5 text-[12px] text-muted-foreground font-mono tabular-nums">{p.code}</td>
                  <td className="px-3 py-2.5 text-[12px] text-foreground font-mono tabular-nums">{fmtBudget(p.budget_total)}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className="inline-flex items-center px-1.5 h-5 rounded text-[11px] font-medium"
                      style={
                        p.is_active
                          ? { backgroundColor: "var(--status-approved-bg)", color: "var(--status-approved-text)" }
                          : { backgroundColor: "var(--secondary)", color: "var(--muted-foreground)" }
                      }
                    >
                      {p.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      onClick={() => setEditProject({ ...p })}
                      className="h-7 w-7 rounded hover:bg-secondary text-muted-foreground hover:text-foreground inline-flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                      aria-label="Edit project"
                    >
                      <Pencil size={12} strokeWidth={1.5} />
                    </button>
                  </td>
                </tr>
              ))}
              {projects.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-muted-foreground text-[12px]">
                    No projects yet — click &quot;New Project&quot; to create one
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TEMPLATES TAB */}
      {tab === "templates" && <AdminTemplatesTab />}

      {/* INVITE DIALOG */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Invite New User</DialogTitle></DialogHeader>
          <form onSubmit={handleInvite} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Full Name</Label>
              <Input value={inviteForm.name} onChange={(e) => setInviteForm((f) => ({ ...f, name: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label>Email Address</Label>
              <Input type="email" value={inviteForm.email} onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))} required />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={inviteForm.role} onValueChange={(v) => setInviteForm((f) => ({ ...f, role: v as Role }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(ROLE_LABELS) as Role[]).filter((r) => r !== "admin").map((r) => (
                    <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-[11px] text-muted-foreground">
              An email with login credentials will be sent to the invitee.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={loading}>
                {loading ? "Sending…" : "Send Invite"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* EDIT USER DIALOG */}
      {editUser && (
        <Dialog open={!!editUser} onOpenChange={() => setEditUser(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Edit User</DialogTitle></DialogHeader>
            <form onSubmit={handleEditUser} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Full Name</Label>
                <Input value={editUser.name} onChange={(e) => setEditUser((u) => u ? { ...u, name: e.target.value } : u)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Role</Label>
                <Select value={editUser.role} onValueChange={(v) => setEditUser((u) => u ? { ...u, role: v as Role, project_ids: [] } : u)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ROLE_LABELS) as Role[]).filter((r) => r !== "admin").map((r) => (
                      <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {["executive_producer", "accountant"].includes(editUser.role) && (
                <div className="space-y-1.5">
                  <Label>Projects</Label>
                  <div className="space-y-1.5 border border-border rounded-md p-3 max-h-40 overflow-y-auto bg-card">
                    {projects.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editUser.project_ids.includes(p.id)}
                          onChange={(e) => setEditUser((u) => u ? {
                            ...u,
                            project_ids: e.target.checked ? [...u.project_ids, p.id] : u.project_ids.filter((id) => id !== p.id),
                          } : u)}
                          className="rounded"
                        />
                        <span className="text-[13px]">{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditUser(null)}>Cancel</Button>
                <Button type="submit" disabled={loading}>
                  {loading ? "Saving…" : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* CREATE PROJECT DIALOG */}
      <Dialog open={createProjectOpen} onOpenChange={setCreateProjectOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create New Project</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateProject} className="space-y-3">
            <div className="space-y-1.5">
              <Label>Project Name *</Label>
              <Input value={projectForm.name} onChange={(e) => setProjectForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Ranam" required />
            </div>
            <div className="space-y-1.5">
              <Label>Project Code *</Label>
              <Input value={projectForm.code} onChange={(e) => setProjectForm((f) => ({ ...f, code: e.target.value }))} placeholder="e.g. SVC-71" required />
            </div>
            <div className="space-y-1.5">
              <Label>Total Budget (₹) *</Label>
              <Input type="number" min="0" value={projectForm.budget_total} onChange={(e) => setProjectForm((f) => ({ ...f, budget_total: e.target.value }))} placeholder="e.g. 12000000" required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateProjectOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={loading}>
                {loading ? "Creating…" : "Create Project"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* EDIT PROJECT DIALOG */}
      {editProject && (
        <Dialog open={!!editProject} onOpenChange={() => setEditProject(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Edit Project</DialogTitle></DialogHeader>
            <form onSubmit={handleEditProject} className="space-y-3">
              <div className="space-y-1.5">
                <Label>Project Name</Label>
                <Input value={editProject.name} onChange={(e) => setEditProject((p) => p ? { ...p, name: e.target.value } : p)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Total Budget (₹)</Label>
                <Input type="number" min="0" value={editProject.budget_total} onChange={(e) => setEditProject((p) => p ? { ...p, budget_total: e.target.value } : p)} />
              </div>
              <div className="space-y-1.5">
                <Label>Production House Name</Label>
                <Input value={editProject.production_house_name} onChange={(e) => setEditProject((p) => p ? { ...p, production_house_name: e.target.value } : p)} />
              </div>
              <div className="space-y-1.5">
                <Label>Accountant Email</Label>
                <Input type="email" value={editProject.accountant_email} onChange={(e) => setEditProject((p) => p ? { ...p, accountant_email: e.target.value } : p)} />
              </div>
              <div className="flex items-center gap-2">
                <Switch checked={editProject.is_active} onCheckedChange={(v) => setEditProject((p) => p ? { ...p, is_active: v } : p)} />
                <Label>Active</Label>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditProject(null)}>Cancel</Button>
                <Button type="submit" disabled={loading}>
                  {loading ? "Saving…" : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
