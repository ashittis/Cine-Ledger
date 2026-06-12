"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";
import { getGroupForHead } from "@/app/lib/expenseTaxonomy";
import { useConfirm } from "@/app/context/ConfirmDialog";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { EditableSheet, type SheetColumn } from "@/app/components/shared/EditableSheet";
import { TaxonomyDropdown } from "@/app/components/shared/TaxonomyDropdown";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs";
import { Button } from "@/app/components/ui/button";
import { formatINR } from "@/app/lib/formatters";
import { toast } from "sonner";
import { Plus, Save, Trash2, ListPlus } from "lucide-react";

// Editor roles — everyone else gets a read-only view (matches the other shared
// budgeting surfaces).
const TMB_EDIT_ROLES = new Set(["accountant", "accounts_team", "admin"]);

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const fmtMoney = (v: number | null) => (v === null || v === undefined ? "—" : formatINR(v));

interface TMBApi {
  id: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  description: string;
  vendor_party: string;
  budgeted_amount: number | string;
  paid: number | string;
  balance: number | string;
}

interface TMBRow {
  _key: number;
  id?: string;
  expense_group: string;
  head_of_expense: string;
  sub_head_of_expense: string;
  description: string;
  vendor_party: string;
  budgeted_amount: number | null;
  paid: number;
  balance: number;
}

let _seq = 1;

const fromLine = (l: TMBApi): TMBRow => ({
  _key: _seq++,
  id: l.id,
  expense_group: getGroupForHead(l.head_of_expense),
  head_of_expense: l.head_of_expense,
  sub_head_of_expense: l.sub_head_of_expense,
  description: l.description || "",
  vendor_party: l.vendor_party || "",
  budgeted_amount: Number(l.budgeted_amount),
  paid: Number(l.paid),
  balance: Number(l.balance),
});

const blankRow = (): TMBRow => ({
  _key: _seq++,
  expense_group: "", head_of_expense: "", sub_head_of_expense: "", description: "", vendor_party: "",
  budgeted_amount: null, paid: 0, balance: 0,
});

const buildBody = (r: TMBRow): Record<string, unknown> => ({
  head_of_expense: r.head_of_expense,
  sub_head_of_expense: r.sub_head_of_expense,
  description: r.description,
  vendor_party: r.vendor_party,
  budgeted_amount: num(r.budgeted_amount),
});

const canCreate = (r: TMBRow) => !!r.head_of_expense && !!r.sub_head_of_expense && !!r.expense_group;

export function MovieBudgetPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { projectId } = useParams() as { projectId: string };
  const canEdit = !!user && TMB_EDIT_ROLES.has(user.role);
  const backHref =
    user?.role === "accounts_team" ? "/accounts-team"
    : user?.role === "ceo" ? "/ceo"
    : user?.role === "finance_controller" ? "/finance-controller"
    : "/accountant";
  const taxonomy = useProjectTaxonomy(projectId);

  // Viewers have no entry tab — open straight on the entered list.
  const [tab, setTab] = useState<string>(canEdit ? "enter" : "view");
  const [savedRows, setSavedRows] = useState<TMBRow[]>([]);
  const [draftRows, setDraftRows] = useState<TMBRow[]>(() => Array.from({ length: 5 }, blankRow));
  const [loading, setLoading] = useState(true);
  const [savingList, setSavingList] = useState(false);

  const dirty = useRef<Set<number>>(new Set());

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const lines = await api.get<TMBApi[]>(`/projects/${projectId}/total-movie-budget`);
      setSavedRows(lines.map(fromLine));
    } catch {
      setSavedRows([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => { load(); }, [load]);

  const patchRow = (key: number, mut: (r: TMBRow) => TMBRow) => {
    setDraftRows((p) => p.map((r) => (r._key === key ? mut(r) : r)));
    setSavedRows((p) => p.map((r) => (r._key === key ? mut(r) : r)));
  };

  const onCellChange = useCallback((rowKey: number | string, field: string, value: unknown) => {
    const key = typeof rowKey === "number" ? rowKey : Number(rowKey);
    patchRow(key, (r) => {
      if (field === "expense_group" && value !== r.expense_group) {
        return { ...r, expense_group: String(value ?? ""), head_of_expense: "", sub_head_of_expense: "" };
      }
      if (field === "head_of_expense" && value !== r.head_of_expense) {
        return { ...r, head_of_expense: String(value ?? ""), sub_head_of_expense: "", expense_group: getGroupForHead(String(value ?? "")) };
      }
      return { ...r, [field]: value } as TMBRow;
    });
    dirty.current.add(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addDraftRows = () => setDraftRows((p) => [...p, ...Array.from({ length: 5 }, blankRow)]);

  const onDeleteRow = useCallback(async (r: TMBRow) => {
    const ok = await confirm({
      title: "Delete this line?",
      description: r.id ? "This budget line will be removed." : "This unsaved row will be discarded.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    if (r.id) {
      try {
        await api.delete(`/total-movie-budget/${r.id}`);
        toast.success("Line deleted");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Delete failed");
        return;
      }
    }
    setDraftRows((p) => p.filter((x) => x._key !== r._key));
    setSavedRows((p) => p.filter((x) => x._key !== r._key));
  }, [confirm]);

  const flushAndSave = async () => {
    setSavingList(true);
    try {
      // New draft rows complete enough to create → one bulk call.
      const newLines = draftRows.filter((r) => !r.id && canCreate(r));
      if (newLines.length) {
        await api.post(`/projects/${projectId}/total-movie-budget/bulk`, {
          lines: newLines.map(buildBody),
        });
      }
      // Existing rows edited in the View tab → patch each.
      for (const k of dirty.current) {
        const r = savedRows.find((x) => x._key === k);
        if (r?.id) await api.patch(`/total-movie-budget/${r.id}`, buildBody(r));
      }
      dirty.current.clear();
      toast.success("All changes saved");
      setDraftRows(Array.from({ length: 5 }, blankRow));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSavingList(false);
    }
  };

  // Full column set (View tab) — includes computed Paid / Balance + delete.
  const columns = useMemo<SheetColumn<TMBRow>[]>(() => ([
    { key: "expense_group", header: "Group", type: "select", width: 220,
      placeholder: "Select group…", options: () => taxonomy.groups,
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={taxonomy.groups} onChange={(next) => onChange(next)}
          placeholder="Select group…" />
      ) },
    { key: "head_of_expense", header: "Head of Expense", type: "select", width: 220,
      placeholder: "Select head…", options: (r) => r.expense_group ? taxonomy.getHeadsForGroup(r.expense_group) : taxonomy.heads,
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={row.expense_group ? taxonomy.getHeadsForGroup(row.expense_group) : taxonomy.heads}
          onChange={(next) => onChange(next)}
          onAdd={async (name, phase) => { await taxonomy.addHead(name, phase, row.expense_group || undefined); }}
          placeholder={row.expense_group ? "Select head…" : "Pick group first"} addLabel="head of expense"
          requirePhaseOnAdd disabled={false} />
      ) },
    { key: "sub_head_of_expense", header: "Sub Head of Expense", type: "select", width: 220,
      placeholder: "Select sub-head…", options: (r) => taxonomy.getSubheads(r.head_of_expense),
      renderEdit: (row, value, onChange) => (
        <TaxonomyDropdown bare value={typeof value === "string" ? value : ""}
          options={taxonomy.getSubheads(row.head_of_expense)} onChange={(next) => onChange(next)}
          onAdd={row.head_of_expense ? async (name) => { await taxonomy.addSubhead(row.head_of_expense, name); } : undefined}
          placeholder={row.head_of_expense ? "Select sub-head…" : "Pick head first"} addLabel="sub head" disabled={!row.head_of_expense} />
      ) },
    { key: "description", header: "Description", type: "text", width: 360, placeholder: "Description…" },
    { key: "vendor_party", header: "Vendor / Party", type: "text", width: 220, placeholder: "Vendor / party…" },
    { key: "budgeted_amount", header: "Budgeted", type: "number", money: true, width: 150, placeholder: "0" },
    { key: "paid", header: "Paid", type: "computed", width: 150, format: fmtMoney, compute: (r) => r.paid,
      cellClass: "text-muted-foreground" },
    { key: "balance", header: "Balance", type: "computed", width: 150, format: fmtMoney,
      compute: (r) => num(r.budgeted_amount) - num(r.paid), cellClass: "font-semibold bg-[#eef2ff]" },
    { key: "_actions", header: "", type: "action", width: 48,
      render: (r) => (
        <button onClick={() => onDeleteRow(r)} title="Delete line"
          className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-destructive">
          <Trash2 size={14} />
        </button>
      ) },
  ] as SheetColumn<TMBRow>[]).filter((c) => canEdit || c.key !== "_actions"),
    [taxonomy, onDeleteRow, canEdit]);

  // Entry tab omits the computed Paid / Balance (always 0 on a fresh draft).
  const enterColumns = useMemo<SheetColumn<TMBRow>[]>(
    () => columns.filter((c) => c.key !== "paid" && c.key !== "balance" && c.key !== "_actions"),
    [columns],
  );

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref={backHref}
        actions={
          canEdit ? (
            <Button size="sm" disabled={savingList} onClick={flushAndSave}>
              <Save size={14} strokeWidth={1.5} /> {savingList ? "Saving…" : "Save all"}
            </Button>
          ) : null
        }
      />

      <Tabs value={tab} onValueChange={(v) => { setTab(v); if (v === "view") load(); }} className="flex-1 min-h-0 flex flex-col">
        <div className="px-6 pt-3 border-b bg-card flex-shrink-0">
          <TabsList className="bg-transparent gap-1">
            {canEdit && (
              <TabsTrigger value="enter" className="text-[13px]"><ListPlus size={14} className="mr-1.5" /> Enter items</TabsTrigger>
            )}
            <TabsTrigger value="view" className="text-[13px]">
              Entered items
              <span className="ml-1.5 text-[11px] text-muted-foreground font-mono tabular-nums">{savedRows.length}</span>
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ── Enter items ─────────────────────────────────────────────────── */}
        <TabsContent value="enter" className="flex-1 min-h-0 m-0 flex flex-col">
          <div className="px-6 py-2 border-b bg-card flex items-center gap-3 flex-shrink-0">
            <span className="text-[12px] text-muted-foreground">
              Fill a row to add a budget line — click <strong>Save all</strong> to record it (requires Head and Sub Head). Budgeted totals feed the Budget Breakdown.
            </span>
            <Button variant="outline" size="sm" className="ml-auto" onClick={addDraftRows}>
              <Plus size={14} /> Add rows
            </Button>
          </div>
          <div className="flex-1 min-h-0">
            <EditableSheet<TMBRow>
              columns={enterColumns}
              rows={draftRows}
              rowKey={(r) => r._key}
              onCellChange={onCellChange}
              readOnly={!canEdit}
              storageKey="total-movie-budget-enter-v2"
            />
          </div>
        </TabsContent>

        {/* ── Entered items ───────────────────────────────────────────────── */}
        <TabsContent value="view" className="flex-1 min-h-0 m-0">
          {loading ? (
            <div className="flex items-center justify-center h-40 text-muted-foreground text-[13px]">Loading…</div>
          ) : savedRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 gap-2 text-muted-foreground">
              <p className="text-sm">No budget lines yet.</p>
              {canEdit && (
                <Button variant="outline" size="sm" onClick={() => setTab("enter")}>
                  <ListPlus size={14} /> Enter your first line
                </Button>
              )}
            </div>
          ) : (
            <EditableSheet<TMBRow>
              columns={columns}
              rows={savedRows}
              rowKey={(r) => r._key}
              onCellChange={onCellChange}
              readOnly={!canEdit}
              storageKey="total-movie-budget-view-v2"
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
