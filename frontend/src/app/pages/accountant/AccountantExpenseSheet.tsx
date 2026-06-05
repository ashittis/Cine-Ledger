"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ExpenseSheetTable } from "@/app/components/shared/ExpenseSheetTable";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";
import { DateStripNav } from "@/app/components/shared/DateStripNav";
import { AddEntryDrawer } from "@/app/pages/accountant/AddEntryDrawer";
import { SpreadsheetEntryGrid } from "@/app/pages/accountant/SpreadsheetEntryGrid";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Button } from "@/app/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { Plus, Table2, FormInput, Save, HelpCircle } from "lucide-react";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/app/components/ui/tooltip";
import { cn } from "@/app/components/ui/utils";
import { todayISO } from "@/app/lib/formatters";
import { CATEGORIES } from "@/app/lib/constants";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from "@/app/components/ui/alert-dialog";
import { useConfirm } from "@/app/context/ConfirmDialog";

export function AccountantExpenseSheet() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { projectId } = useParams() as { projectId: string };
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editEntry, setEditEntry] = useState<EntryRow | null>(null);
  const [deleteEntry, setDeleteEntry] = useState<EntryRow | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [nextPr, setNextPr] = useState<number>(1);
  const [stamping, setStamping] = useState(false);
  const [entryMode, setEntryMode] = useState<"list" | "spreadsheet">(() => {
    if (typeof window === "undefined") return "spreadsheet";
    // v4: migrate old "cashier-expense-mode" key into new "accountant-expense-mode".
    const legacy = window.localStorage.getItem("cashier-expense-mode");
    if (legacy !== null) {
      try {
        window.localStorage.setItem("accountant-expense-mode", legacy);
        window.localStorage.removeItem("cashier-expense-mode");
      } catch {}
      return legacy === "list" ? "list" : "spreadsheet";
    }
    const v = window.localStorage.getItem("accountant-expense-mode");
    return v === "list" ? "list" : "spreadsheet";
  });
  useEffect(() => {
    try { window.localStorage.setItem("accountant-expense-mode", entryMode); } catch {}
  }, [entryMode]);

  const loadEntries = useCallback(() => {
    if (!projectId) return;
    setLoading(true);
    const params = new URLSearchParams();
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    params.set("date_from", selectedDate);
    params.set("date_to", selectedDate);
    params.set("limit", "200");
    api.get<{ entries: EntryRow[] }>(`/projects/${projectId}/entries?${params}`)
      .then((d) => setEntries(d.entries))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectId, categoryFilter, selectedDate]);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  // Fetch the project's current next-PR badge value.
  const loadNextPr = useCallback(() => {
    if (!projectId) return;
    api
      .get<{ next_payment_req_no: number }>(`/projects/${projectId}`)
      .then((p) => setNextPr(p.next_payment_req_no ?? 1))
      .catch(() => {});
  }, [projectId]);

  useEffect(() => { loadNextPr(); }, [loadNextPr, refreshKey]);

  // All currently-visible entries on the selected date that haven't been
  // bundled into a PR yet — these are the candidates for the next Save all.
  const unstampedIds = entries
    .filter((e) => e.payment_req_no == null)
    .map((e) => e.id);

  const handleSaveAll = async () => {
    if (unstampedIds.length === 0) return;
    const ok = await confirm({
      title: `Bundle as Payment Requisition #${nextPr}?`,
      description: `${unstampedIds.length} unstamped entr${unstampedIds.length === 1 ? "y" : "ies"} on ${selectedDate} will be locked into PR #${nextPr}. The counter then advances to #${nextPr + 1}.`,
      confirmLabel: `Save as PR #${nextPr}`,
      tone: "default",
    });
    if (!ok) return;
    setStamping(true);
    try {
      const res = await api.post<{ payment_req_no: number; stamped_count: number }>(
        `/projects/${projectId}/payment-requisitions/stamp`,
        { entry_ids: unstampedIds },
      );
      toast.success(
        `Payment Requisition #${res.payment_req_no} saved · ${res.stamped_count} entries`,
      );
      loadEntries();
      loadNextPr();
      setRefreshKey((k) => k + 1);
    } catch (err: any) {
      toast.error(err?.message || "Could not save Payment Requisition");
    } finally {
      setStamping(false);
    }
  };

  const handleEdit = (entry: EntryRow) => {
    setEditEntry(entry);
    setDrawerOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteEntry) return;
    try {
      await api.delete(`/entries/${deleteEntry.id}`);
      toast.success("Entry deleted");
      loadEntries();
      setRefreshKey((k) => k + 1);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setDeleteEntry(null);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref="/accountant"
        actions={
          entryMode === "list" ? (
            <Button className="gap-1.5"
              onClick={() => { setEditEntry(null); setDrawerOpen(true); }}>
              <Plus size={13} strokeWidth={1.5} /> Log Entry
            </Button>
          ) : null
        }
      />

      {/* Filters + entry-mode toggle */}
      <div className="px-6 py-2.5 border-b border-border bg-card flex flex-wrap items-center gap-3 flex-shrink-0">
        <span className="text-[12px] font-semibold text-foreground tracking-[-0.01em]">New Payment Requisition</span>
        <span
          className="inline-flex items-center h-6 px-2 rounded text-[11px] font-mono tabular-nums font-medium bg-primary/10 text-primary"
          title="The next Payment Requisition number — increments each time you click Save all"
        >
          Next PR #{nextPr}
        </span>
        <TooltipProvider delayDuration={250}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center justify-center h-5 w-5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                aria-label="Status vs PR explained"
              >
                <HelpCircle size={13} strokeWidth={1.5} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-[280px] text-[11px] leading-relaxed">
              <p className="font-semibold mb-1">Status and PR are independent.</p>
              <p>
                <span className="font-semibold">Status</span> tracks where the entry is in the
                approval workflow (Pending → Under Review → Approved → Released).
              </p>
              <p className="mt-1">
                <span className="font-semibold">PR #</span> groups entries into a payment
                requisition batch when you click <span className="font-semibold">Save all</span>.
                An entry can be PR-stamped while still Pending, and vice versa — the two move
                on their own clocks.
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        {entryMode === "list" && unstampedIds.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            disabled={stamping}
            onClick={handleSaveAll}
          >
            <Save size={13} strokeWidth={1.5} />
            {stamping ? "Saving…" : `Save all (${unstampedIds.length})`}
          </Button>
        )}
        {projectId && (
          <DateStripNav
            projectId={projectId}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            refreshKey={refreshKey}
          />
        )}
        {entryMode === "list" && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="h-8 w-48 text-[12px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className={cn(
          "flex items-center rounded-md border border-border overflow-hidden bg-card",
          entryMode === "spreadsheet" && "ml-auto",
        )}>
          {([
            { v: "list", label: "Form", icon: FormInput },
            { v: "spreadsheet", label: "Spreadsheet", icon: Table2 },
          ] as const).map(({ v, label, icon: Icon }) => (
            <button key={v} onClick={() => setEntryMode(v)}
              className={cn(
                "flex items-center gap-1.5 px-2.5 h-7 text-[12px] transition-colors",
                entryMode === v
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}>
              <Icon size={13} strokeWidth={1.5} /> {label}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      {entryMode === "spreadsheet" ? (
        <div className="flex-1 overflow-hidden">
          <SpreadsheetEntryGrid
            projectId={projectId}
            selectedDate={selectedDate}
            onSaved={() => {
              loadEntries();
              loadNextPr();
              setRefreshKey((k) => k + 1);
            }}
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto bg-card">
          {loading ? (
            <div className="flex items-center justify-center h-32 text-muted-foreground text-[12px]">Loading…</div>
          ) : (
            <ExpenseSheetTable
              entries={entries}
              canEdit
              currentUserId={user?.id}
              onEdit={handleEdit}
              onDelete={setDeleteEntry}
            />
          )}
        </div>
      )}

      {/* Add/Edit Entry Modal */}
      <AddEntryDrawer
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); setEditEntry(null); }}
        projectId={projectId}
        editEntry={editEntry}
        selectedDate={selectedDate}
        onSaved={() => { loadEntries(); setRefreshKey((k) => k + 1); }}
      />

      {/* Delete confirm */}
      <AlertDialog open={!!deleteEntry} onOpenChange={() => setDeleteEntry(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Entry?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete &quot;{deleteEntry?.description}&quot;. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteConfirm} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
