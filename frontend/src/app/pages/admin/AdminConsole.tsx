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
import { UserPlus, Pencil, FolderPlus, Users, Folders, Trash2 } from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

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

// ── Constants ─────────────────────────────────────────────────────────────────

const ROLE_BADGE: Record<Role, string> = {
  admin: "bg-purple-100 text-purple-800",
  producer: "bg-blue-100 text-blue-800",
  executive_producer: "bg-indigo-100 text-indigo-800",
  cashier: "bg-amber-100 text-amber-800",
  accountant: "bg-green-100 text-green-800",
};

const INVITE_BADGE: Record<string, { cls: string; label: string }> = {
  pending:  { cls: "bg-amber-100 text-amber-700",  label: "Pending" },
  accepted: { cls: "bg-green-100 text-green-700",  label: "Accepted" },
  rejected: { cls: "bg-red-100 text-red-700",      label: "Rejected" },
};

const fmtBudget = (v: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(v));

// ── Main component ─────────────────────────────────────────────────────────────

export function AdminConsole() {
  const [tab, setTab] = useState<"users" | "projects">("users");
  const [users, setUsers] = useState<User[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  // invite state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ name: "", email: "", role: "cashier" as Role });

  // edit user state
  const [editUser, setEditUser] = useState<User | null>(null);

  // create project state
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [projectForm, setProjectForm] = useState({ name: "", code: "", budget_total: "" });

  // edit project state
  const [editProject, setEditProject] = useState<Project | null>(null);

  const [loading, setLoading] = useState(false);

  const reloadUsers    = () => api.get<User[]>("/users").then(setUsers).catch(() => {});
  const reloadProjects = () => api.get<Project[]>("/projects").then(setProjects).catch(() => {});

  useEffect(() => {
    reloadUsers();
    reloadProjects();
  }, []);

  // ── Invite ─────────────────────────────────────────────────────────────────

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await api.post("/users/invite", inviteForm);
      toast.success("Invite sent — the user will receive an email with login credentials");
      setInviteOpen(false);
      setInviteForm({ name: "", email: "", role: "cashier" });
      reloadUsers();
    } catch (err: any) {
      toast.error(err.message || "Failed to send invite");
    } finally {
      setLoading(false);
    }
  };

  // ── Edit user ──────────────────────────────────────────────────────────────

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
    if (!confirm(`Delete ${user.name} permanently? This cannot be undone.`)) return;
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

  // ── Create project ─────────────────────────────────────────────────────────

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

  // ── Edit project ───────────────────────────────────────────────────────────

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

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#1A2B4A]">Admin Console</h1>
          <p className="text-sm text-gray-500 mt-0.5">Manage projects, users and access</p>
        </div>
        {tab === "users" && (
          <Button onClick={() => setInviteOpen(true)} className="bg-[#2563EB] hover:bg-[#1D4ED8] gap-1.5">
            <UserPlus size={15} /> Invite User
          </Button>
        )}
        {tab === "projects" && (
          <Button onClick={() => setCreateProjectOpen(true)} className="bg-[#2563EB] hover:bg-[#1D4ED8] gap-1.5">
            <FolderPlus size={15} /> New Project
          </Button>
        )}
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 mb-5 border-b border-gray-200">
        {([["users", Users, "Users"], ["projects", Folders, "Projects"]] as const).map(([key, Icon, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === key
                ? "border-[#2563EB] text-[#2563EB]"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {/* ── USERS TAB ─────────────────────────────────────────────────────── */}
      {tab === "users" && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-gray-50">
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Name</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Email</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Role</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Projects</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Invite</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Active</th>
                <th className="text-right px-4 py-3 text-gray-500 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.map((u) => {
                const userProjects = projects.filter((p) => u.project_ids.includes(p.id));
                const inv = INVITE_BADGE[u.invite_status] ?? INVITE_BADGE.accepted;
                return (
                  <tr key={u.id} className="hover:bg-gray-50/50">
                    <td className="px-4 py-3 font-medium text-[#1A2B4A]">{u.name}</td>
                    <td className="px-4 py-3 text-gray-600">{u.email}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_BADGE[u.role]}`}>
                        {ROLE_LABELS[u.role]}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-500 text-xs">
                      {userProjects.length ? userProjects.map((p) => p.code).join(", ") : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${inv.cls}`}>
                        {inv.label}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Switch checked={u.is_active} onCheckedChange={() => handleToggleActive(u)} />
                    </td>
                    <td className="px-4 py-3 text-right flex items-center justify-end gap-1">
                      <button
                        onClick={() => setEditUser({ ...u })}
                        className="p-1.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteUser(u)}
                        className="p-1.5 rounded hover:bg-red-50 text-gray-400 hover:text-red-500"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400 text-sm">No users yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ── PROJECTS TAB ──────────────────────────────────────────────────── */}
      {tab === "projects" && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-gray-50">
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Project</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Code</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Budget</th>
                <th className="text-left px-4 py-3 text-gray-500 font-medium">Active</th>
                <th className="text-right px-4 py-3 text-gray-500 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {projects.map((p) => (
                <tr key={p.id} className="hover:bg-gray-50/50">
                  <td className="px-4 py-3 font-medium text-[#1A2B4A]">{p.name}</td>
                  <td className="px-4 py-3 font-mono text-gray-600 text-xs">{p.code}</td>
                  <td className="px-4 py-3 font-mono text-gray-600 text-xs">{fmtBudget(p.budget_total)}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${p.is_active ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                      {p.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => setEditProject({ ...p })}
                      className="p-1.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                    >
                      <Pencil size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {projects.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400 text-sm">No projects yet — click "New Project" to create one</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ── INVITE DIALOG ─────────────────────────────────────────────────── */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Invite New User</DialogTitle></DialogHeader>
          <form onSubmit={handleInvite} className="space-y-4">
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
            <p className="text-xs text-gray-500">An email with login credentials will be sent to the invitee. Project assignment can be done later from the user edit dialog.</p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={loading} className="bg-[#2563EB] hover:bg-[#1D4ED8]">
                {loading ? "Sending…" : "Send Invite"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── EDIT USER DIALOG ──────────────────────────────────────────────── */}
      {editUser && (
        <Dialog open={!!editUser} onOpenChange={() => setEditUser(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Edit User</DialogTitle></DialogHeader>
            <form onSubmit={handleEditUser} className="space-y-4">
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
              {["executive_producer", "cashier"].includes(editUser.role) && (
                <div className="space-y-1.5">
                  <Label>Projects</Label>
                  <div className="space-y-1.5 border rounded-md p-3 max-h-40 overflow-y-auto">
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
                        <span className="text-sm">{p.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditUser(null)}>Cancel</Button>
                <Button type="submit" disabled={loading} className="bg-[#2563EB] hover:bg-[#1D4ED8]">
                  {loading ? "Saving…" : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* ── CREATE PROJECT DIALOG ─────────────────────────────────────────── */}
      <Dialog open={createProjectOpen} onOpenChange={setCreateProjectOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Create New Project</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateProject} className="space-y-4">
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
              <Button type="submit" disabled={loading} className="bg-[#2563EB] hover:bg-[#1D4ED8]">
                {loading ? "Creating…" : "Create Project"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── EDIT PROJECT DIALOG ───────────────────────────────────────────── */}
      {editProject && (
        <Dialog open={!!editProject} onOpenChange={() => setEditProject(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Edit Project</DialogTitle></DialogHeader>
            <form onSubmit={handleEditProject} className="space-y-4">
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
                <Button type="submit" disabled={loading} className="bg-[#2563EB] hover:bg-[#1D4ED8]">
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
