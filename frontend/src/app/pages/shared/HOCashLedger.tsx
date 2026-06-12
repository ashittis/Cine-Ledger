"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { api } from "@/app/lib/api";
import { useProjectStream } from "@/app/hooks/useProjectStream";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { ROLE_LABELS, type Role } from "@/app/lib/constants";
import { formatINRZero, formatDate, formatPrNumber, todayISO } from "@/app/lib/formatters";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Badge } from "@/app/components/ui/badge";
import { toast } from "sonner";
import { Wallet, Receipt, ArrowDownToLine, ArrowUpFromLine, Banknote } from "lucide-react";

/** Approver choices for an H/O expense PR — fixed to the three review roles,
 * each deselectable (the Account's Team preparer is step 0). */
const HO_APPROVER_ROLES: Role[] = ["finance_controller", "ceo", "producer"];

interface HOPRItem {
  id: string;
  pr_no: number;
  pr_type: string;
  status: string;
  title: string;
  total_amount: number | string;
  awaiting_role: Role | null;
  raised_at: string | null;
  created_at: string;
}

interface HOEntry {
  id: string;
  entry_number: number;
  entry_date: string;
  vendor_name: string;
  head_of_expense: string | null;
  sub_head_of_expense: string | null;
  description: string;
  amount_to_be_paid: number | string;
  extra?: Record<string, unknown>;
}

interface ProjectOption {
  id: string;
  name: string;
  code: string;
}

/**
 * H/O Cash Ledger — Account's Team only. The team raises an H/O expense PR
 * (amount request through a Finance Controller / CEO / Producer chain); once
 * the PR is marked PAID the amount counts as "Received". Expenses are then
 * noted here purely to track where the received money went:
 *   In hand = Σ paid H/O PRs − Σ noted expenses.
 * Noted expenses never touch the movie budget or any cashier's float.
 */
export function HOCashLedger() {
  const { projectId } = useParams() as { projectId: string };

  const [prs, setPrs] = useState<HOPRItem[]>([]);
  const [expenses, setExpenses] = useState<HOEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [spendOpen, setSpendOpen] = useState(false);
  const [allProjects, setAllProjects] = useState<ProjectOption[]>([]);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const [prList, entryList, projectList] = await Promise.all([
        api.get<HOPRItem[]>(
          `/projects/${projectId}/payment-requisitions/queue?pr_type=ho_expense`,
          { fresh: true },
        ),
        api.get<{ entries: HOEntry[] }>(`/projects/${projectId}/entries?limit=500`, { fresh: true }),
        api.get<ProjectOption[]>("/projects"),
      ]);
      setPrs(prList);
      setExpenses((entryList.entries || []).filter((e) => e.extra?.ho_cash === true));
      setAllProjects(projectList);
    } catch {
      setPrs([]);
      setExpenses([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);
  useProjectStream(projectId, "requisitions", () => load(), { enabled: !!projectId });
  useProjectStream(projectId, "entries", () => load(), { enabled: !!projectId });

  const received = useMemo(
    () => prs.filter((p) => p.status === "paid").reduce((s, p) => s + Number(p.total_amount || 0), 0),
    [prs],
  );
  const spent = useMemo(
    () => expenses.reduce((s, e) => s + Number(e.amount_to_be_paid || 0), 0),
    [expenses],
  );
  const inHand = received - spent;

  const sortedExpenses = useMemo(
    () => [...expenses].sort((a, b) =>
      (b.entry_date || "").localeCompare(a.entry_date || "") ||
      (b.entry_number ?? 0) - (a.entry_number ?? 0)),
    [expenses],
  );

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref="/accounts-team"
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" className="gap-1.5" onClick={() => setRaiseOpen(true)}>
              <Wallet size={13} strokeWidth={1.5} /> Raise PR
            </Button>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setSpendOpen(true)}
              title="Note an expense spent from the received H/O amount (tracking only)">
              <Receipt size={13} strokeWidth={1.5} /> Add Expense
            </Button>
          </div>
        }
      />

      {/* ── Position summary ─────────────────────────────────────────────── */}
      <div className="px-6 py-4 flex-shrink-0">
        <div className="bg-card border border-border rounded-xl p-5">
          <p className="text-[11px] uppercase tracking-[0.06em] text-muted-foreground font-medium">
            H/O Cash Position
          </p>
          <div className="mt-3 grid grid-cols-3 gap-6">
            <div>
              <p className="text-[11px] text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                <ArrowDownToLine size={12} /> Received
              </p>
              <p className="mt-1 text-2xl font-mono font-bold text-foreground">{formatINRZero(received)}</p>
              <p className="text-[11px] text-muted-foreground">Σ paid H/O PRs</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                <ArrowUpFromLine size={12} /> Spent
              </p>
              <p className="mt-1 text-2xl font-mono font-bold text-foreground">{formatINRZero(spent)}</p>
              <p className="text-[11px] text-muted-foreground">Σ noted expenses</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground uppercase tracking-wide flex items-center gap-1">
                <Banknote size={12} /> In hand
              </p>
              <p className={`mt-1 text-2xl font-mono font-bold ${inHand < 0 ? "text-danger" : "text-success"}`}>
                {formatINRZero(inHand)}
              </p>
              <p className="text-[11px] text-muted-foreground">Received − Spent</p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-6 space-y-5">
        {/* ── H/O PRs ─────────────────────────────────────────────────────── */}
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center">
            <p className="text-[12px] font-semibold text-foreground">H/O Expense PRs</p>
            <span className="ml-1.5 text-[11px] text-muted-foreground font-mono tabular-nums">{prs.length}</span>
          </div>
          {loading ? (
            <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">Loading…</p>
          ) : prs.length === 0 ? (
            <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">
              No H/O PRs yet — click <strong>Raise PR</strong> to request an amount.
            </p>
          ) : (
            <table className="w-full text-[12px]">
              <tbody>
                {prs.map((p) => <HOPRRow key={p.id} pr={p} projectId={projectId} />)}
              </tbody>
            </table>
          )}
        </div>

        {/* ── Noted expenses ──────────────────────────────────────────────── */}
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center">
            <p className="text-[12px] font-semibold text-foreground">Noted Expenses</p>
            <span className="ml-1.5 text-[11px] text-muted-foreground font-mono tabular-nums">{expenses.length}</span>
          </div>
          {loading ? (
            <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">Loading…</p>
          ) : sortedExpenses.length === 0 ? (
            <p className="px-4 py-6 text-center text-[12px] text-muted-foreground">
              Nothing noted yet — use <strong>Add Expense</strong> to track where the received amount is spent.
            </p>
          ) : (
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-border text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                  <th className="px-4 py-2 text-left">Date</th>
                  <th className="px-3 py-2 text-left">Receiver</th>
                  <th className="px-3 py-2 text-left">For</th>
                  <th className="px-3 py-2 text-left">Head</th>
                  <th className="px-3 py-2 text-left">Sub Head</th>
                  <th className="px-3 py-2 text-left">Description</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {sortedExpenses.map((e) => {
                  const hoFor = e.extra?.ho_for as string | undefined;
                  const forProject = hoFor && hoFor !== "office"
                    ? allProjects.find((p) => p.id === hoFor)
                    : null;
                  const forLabel = forProject
                    ? `${forProject.code} — ${forProject.name}`
                    : "Office";
                  return (
                    <tr key={e.id} className="border-b border-border/60 hover:bg-secondary/20">
                      <td className="px-4 py-2 text-muted-foreground whitespace-nowrap">{formatDate(e.entry_date)}</td>
                      <td className="px-3 py-2 font-medium text-foreground">{e.vendor_name || "—"}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className={`inline-flex items-center px-1.5 h-5 rounded text-[10px] font-medium ${
                          forProject ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground"
                        }`}>
                          {forLabel}
                        </span>
                      </td>
                      <td className="px-3 py-2">{e.head_of_expense || "—"}</td>
                      <td className="px-3 py-2">{e.sub_head_of_expense || "—"}</td>
                      <td className="px-3 py-2 max-w-[260px] truncate" title={e.description}>{e.description || "—"}</td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold">
                        {formatINRZero(Number(e.amount_to_be_paid))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <HORaisePRDialog
        open={raiseOpen}
        onClose={() => setRaiseOpen(false)}
        projectId={projectId}
        onRaised={() => { setRaiseOpen(false); load(); }}
      />
      <HOAddExpenseDialog
        open={spendOpen}
        onClose={() => setSpendOpen(false)}
        projectId={projectId}
        allProjects={allProjects}
        onSaved={() => { setSpendOpen(false); load(); }}
      />
    </div>
  );
}

function HOPRRow({ pr, projectId }: { pr: HOPRItem; projectId: string }) {
  const router = useRouter();
  const statusTone: Record<string, string> = {
    paid: "text-success", approved: "text-primary", in_approval: "text-warning",
    returned: "text-danger", draft: "text-muted-foreground",
  };
  return (
    <tr
      onClick={() => router.push(`/accounts-team/projects/${projectId}/pr/${pr.id}`)}
      className="border-b border-border/60 last:border-0 hover:bg-secondary/20 cursor-pointer"
    >
      <td className="px-4 py-2.5 font-mono tabular-nums font-semibold whitespace-nowrap">{formatPrNumber(pr.pr_no)}</td>
      <td className="px-3 py-2.5">
        <Badge variant="outline" className={`text-[10px] uppercase tracking-wider ${statusTone[pr.status] ?? ""}`}>
          {pr.status.replace(/_/g, " ")}
        </Badge>
      </td>
      <td className="px-3 py-2.5 max-w-[340px] truncate" title={pr.title}>{pr.title || "—"}</td>
      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">
        {pr.status === "in_approval" && pr.awaiting_role
          ? `With ${ROLE_LABELS[pr.awaiting_role] ?? pr.awaiting_role}`
          : pr.raised_at ? `Raised ${formatDate(pr.raised_at)}` : formatDate(pr.created_at)}
      </td>
      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
        {formatINRZero(Number(pr.total_amount))}
      </td>
    </tr>
  );
}

// ── Raise H/O expense PR ────────────────────────────────────────────────────

interface RaiseFormData { advance_amount: string; title: string; note: string; }

function HORaisePRDialog({
  open, onClose, projectId, onRaised,
}: { open: boolean; onClose: () => void; projectId: string; onRaised: () => void }) {
  const [loading, setLoading] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<RaiseFormData>({
    defaultValues: { advance_amount: "", title: "", note: "" },
  });
  const [selected, setSelected] = useState<Set<Role>>(() => new Set(HO_APPROVER_ROLES));

  useEffect(() => {
    if (open) {
      reset({ advance_amount: "", title: "", note: "" });
      setSelected(new Set(HO_APPROVER_ROLES));
    }
  }, [open, reset]);

  const toggle = (r: Role) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(r)) next.delete(r); else next.add(r);
      return next;
    });

  const picked = useMemo(() => HO_APPROVER_ROLES.filter((r) => selected.has(r)), [selected]);

  const onSubmit = async (data: RaiseFormData) => {
    setLoading(true);
    try {
      const created = await api.post<{ id: string; pr_no: number }>(
        `/projects/${projectId}/payment-requisitions`,
        {
          pr_type: "ho_expense",
          advance_amount: data.advance_amount,
          title: data.title.trim() || "H/O expense",
          note: data.note.trim() || null,
          approver_roles: picked,
        },
      );
      await api.post(`/payment-requisitions/${created.id}/raise`, { approver_roles: picked });
      toast.success(`H/O expense PR-${created.pr_no} raised`);
      onRaised();
    } catch (err) {
      toast.error((err as { message?: string })?.message || "Could not raise the PR");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Raise H/O Expense PR</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label className="text-[11px]" htmlFor="ho_amount">
              Amount (₹) <span className="text-danger">*</span>
            </Label>
            <Input id="ho_amount" type="number" step="0.01" min="0.01" className="h-9 text-[12px]"
              placeholder="e.g. 200000"
              {...register("advance_amount", { required: true, min: 0.01 })} />
            {errors.advance_amount && (
              <p className="text-danger text-[11px] mt-1">Amount must be greater than 0.</p>
            )}
          </div>
          <div>
            <Label className="text-[11px]" htmlFor="ho_title">Title</Label>
            <Input id="ho_title" className="h-9 text-[12px]" placeholder="e.g. Publicity event expenses"
              {...register("title")} />
          </div>
          <div>
            <Label className="text-[11px]" htmlFor="ho_note">Note (optional)</Label>
            <Textarea id="ho_note" className="text-[12px] min-h-20"
              placeholder="Purpose / context for the approvers"
              {...register("note")} />
          </div>

          {/* Chain checklist — FC / CEO / Producer, each deselectable. */}
          <div>
            <Label className="text-[11px] block mb-1.5">Approval chain</Label>
            <div className="rounded-md border border-border divide-y divide-border">
              {HO_APPROVER_ROLES.map((r) => (
                <label key={r} className="flex items-center gap-2.5 px-3 py-2 cursor-pointer hover:bg-accent/30">
                  <Checkbox checked={selected.has(r)} onCheckedChange={() => toggle(r)} disabled={loading} />
                  <span className="text-[12.5px] font-medium text-foreground flex-1">
                    {ROLE_LABELS[r] ?? r}
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {picked.length === 0 ? (
                <span className="text-warning font-medium">No approvers — PR will be auto-approved on raise.</span>
              ) : (
                <>You (Account&apos;s Team) → {picked.map((r) => ROLE_LABELS[r]).join(" → ")}</>
              )}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
            <Button type="submit" disabled={loading}>{loading ? "Raising…" : "Raise PR"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Note an H/O expense ─────────────────────────────────────────────────────

interface SpendFormData {
  vendor_name: string; date: string; amount: string;
  ho_for: string;
  head_of_expense: string; sub_head_of_expense: string; note: string;
}

function HOAddExpenseDialog({
  open, onClose, projectId, allProjects, onSaved,
}: { open: boolean; onClose: () => void; projectId: string; allProjects: ProjectOption[]; onSaved: () => void }) {
  const taxonomy = useProjectTaxonomy(projectId);
  const [loading, setLoading] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState("");
  const { register, handleSubmit, watch, setValue, reset } = useForm<SpendFormData>({
    defaultValues: { vendor_name: "", date: todayISO(), amount: "", ho_for: "office", head_of_expense: "", sub_head_of_expense: "", note: "" },
  });
  const head = watch("head_of_expense");

  useEffect(() => {
    if (open) {
      reset({ vendor_name: "", date: todayISO(), amount: "", ho_for: "office", head_of_expense: "", sub_head_of_expense: "", note: "" });
      setSelectedGroup("");
    }
  }, [open, reset]);

  const subHeadOptions = useMemo(() => (head ? taxonomy.getSubheads(head) : []), [head, taxonomy]);
  const headOptions = useMemo(
    () => selectedGroup ? taxonomy.getHeadsForGroup(selectedGroup) : taxonomy.heads,
    [selectedGroup, taxonomy],
  );

  const onSubmit = async (data: SpendFormData) => {
    setLoading(true);
    try {
      const amt = parseFloat(data.amount) || 0;
      const receiver = data.vendor_name.trim();
      await api.post(`/projects/${projectId}/entries`, {
        entry_date: data.date || todayISO(),
        vendor_name: receiver || "H/O expense",
        category: data.head_of_expense || "H/O expense",
        head_of_expense: data.head_of_expense || null,
        sub_head_of_expense: data.sub_head_of_expense || null,
        description: data.note.trim() || receiver || "H/O expense",
        department: null,
        budget_allocated: 0,
        total_bill_amount: amt,
        advance_paid: 0,
        amount_to_be_paid: amt,
        cgst_rate: 0, cgst_amount: 0,
        sgst_rate: 0, sgst_amount: 0,
        igst_rate: 0, igst_amount: 0,
        gst_amount: 0,
        tds_rate: 0, tds_amount: 0,
        bank_account_name: "", bank_account_number: "", ifsc_code: "",
        pan_number: "", gst_number: "",
        has_bill_copy: false, has_aadhar_gst_copy: false,
        payment_mode: "cash",
        is_advance_breakdown: false,
        // Marks this as an H/O Cash Ledger note (tracking only — never counts
        // into budget burn or any cashier float). ho_for = project ID or "office".
        extra: { ho_cash: true, ho_for: data.ho_for || "office" },
      });
      toast.success("Expense noted");
      onSaved();
    } catch (err) {
      toast.error((err as { message?: string })?.message || "Could not save");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Add H/O Expense</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px]" htmlFor="ho_vendor">Receiver&apos;s name</Label>
              <Input id="ho_vendor" className="h-9 text-[12px]" placeholder="Who was paid"
                {...register("vendor_name")} />
            </div>
            <div>
              <Label className="text-[11px]" htmlFor="ho_date">Date</Label>
              <Input id="ho_date" type="date" className="h-9 text-[12px]" {...register("date")} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px]" htmlFor="ho_for">For (Movie / Office)</Label>
              <select
                id="ho_for"
                className="w-full h-9 px-3 rounded-md border border-input bg-background text-[12px] outline-none focus:ring-2 focus:ring-primary/30"
                value={watch("ho_for")}
                onChange={(e) => setValue("ho_for", e.target.value)}
              >
                <option value="office">Office</option>
                {allProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-[11px]" htmlFor="ho_exp_amount">Amount (₹)</Label>
              <Input id="ho_exp_amount" type="number" step="0.01" className="h-9 text-[12px]"
                placeholder="e.g. 5000" {...register("amount")} />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label className="text-[11px]">Group</Label>
              <TaxonomyDropdown
                value={selectedGroup}
                onChange={(v) => {
                  setSelectedGroup(v);
                  setValue("head_of_expense", "");
                  setValue("sub_head_of_expense", "");
                }}
                options={taxonomy.groups}
                placeholder="Select group…"
              />
            </div>
            <div>
              <Label className="text-[11px]">Head of expense</Label>
              <TaxonomyDropdown
                value={head}
                onChange={(v) => {
                  setValue("head_of_expense", v);
                  setValue("sub_head_of_expense", "");
                  setSelectedGroup(taxonomy.getGroupForHead(v));
                }}
                options={headOptions}
                placeholder={selectedGroup ? "Select head…" : "Pick group first"}
              />
            </div>
            <div>
              <Label className="text-[11px]">Sub head</Label>
              <TaxonomyDropdown
                value={watch("sub_head_of_expense")}
                onChange={(v) => setValue("sub_head_of_expense", v)}
                options={subHeadOptions}
                placeholder={head ? "Select sub-head…" : "Pick a head first"}
                disabled={!head}
              />
            </div>
          </div>

          <div>
            <Label className="text-[11px]" htmlFor="ho_exp_note">Description</Label>
            <Textarea id="ho_exp_note" className="text-[12px] min-h-20"
              placeholder="What was this spent on?" {...register("note")} />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
            <Button type="submit" disabled={loading}>{loading ? "Saving…" : "Note expense"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
