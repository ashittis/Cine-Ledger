"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { todayISO } from "@/app/lib/formatters";
import { ExpenseSheetTable } from "@/app/components/shared/ExpenseSheetTable";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";
import { DateStripNav } from "@/app/components/shared/DateStripNav";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { AddEntryDrawer } from "@/app/pages/accountant/AddEntryDrawer";
import { SpreadsheetEntryGrid } from "@/app/pages/accountant/SpreadsheetEntryGrid";
import { Button } from "@/app/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { Textarea } from "@/app/components/ui/textarea";
import { Label } from "@/app/components/ui/label";
import { toast } from "sonner";
import { Plus, Flag, Pencil, Table2, FormInput } from "lucide-react";
import { cn } from "@/app/components/ui/utils";
import { CATEGORIES } from "@/app/lib/constants";

export function AccountsTeamProjectSheet() {
  const { projectId } = useParams() as { projectId: string };
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [flagEntry, setFlagEntry] = useState<EntryRow | null>(null);
  const [flagNote, setFlagNote] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editEntry, setEditEntry] = useState<EntryRow | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [entryMode, setEntryMode] = useState<"list" | "spreadsheet">(() => {
    if (typeof window === "undefined") return "list";
    // v4: migrate old "accountant-expense-mode" key (now means Account's Team).
    const legacy = window.localStorage.getItem("accountant-expense-mode");
    if (legacy !== null && !window.localStorage.getItem("accounts-team-expense-mode")) {
      try {
        window.localStorage.setItem("accounts-team-expense-mode", legacy);
        // Don't remove the legacy key — Accountant role's component also
        // uses "accountant-expense-mode" post-rename. Leave it for that role.
      } catch {}
    }
    const v = window.localStorage.getItem("accounts-team-expense-mode") || legacy;
    return v === "spreadsheet" ? "spreadsheet" : "list";
  });
  useEffect(() => {
    try { window.localStorage.setItem("accounts-team-expense-mode", entryMode); } catch {}
  }, [entryMode]);

  // Default to the most recent date with entries if today is empty.
  useEffect(() => {
    if (!projectId) return;
    api.get<{ date: string }[]>(`/projects/${projectId}/entry-dates`)
      .then((dates) => {
        if (dates.length > 0 && dates[0].date !== todayISO()) {
          setSelectedDate(dates[0].date);
        }
      })
      .catch(() => {});
  }, [projectId]);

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

  const handleFlag = async () => {
    if (!flagEntry || !flagNote.trim()) return;
    try {
      await api.post(`/entries/${flagEntry.id}/flag`, { note: flagNote });
      toast.success("Entry flagged");
      setFlagEntry(null);
      setFlagNote("");
      loadEntries();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleEdit = (entry: EntryRow) => {
    setEditEntry(entry);
    setDrawerOpen(true);
  };

  const renderActions = (entry: EntryRow) => (
    <>
      <Button size="sm" variant="outline" onClick={() => handleEdit(entry)}>
        <Pencil size={11} strokeWidth={1.5} /> Edit
      </Button>
      <Button
        size="sm"
        variant="outline"
        className="text-danger border-danger/30 hover:bg-danger/5 hover:text-danger"
        onClick={() => { setFlagEntry(entry); setFlagNote(""); }}
      >
        <Flag size={11} strokeWidth={1.5} /> Flag
      </Button>
    </>
  );

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader
        projectId={projectId}
        backHref="/accounts-team"
        actions={
          entryMode === "list" ? (
            <Button className="gap-1.5"
              onClick={() => { setEditEntry(null); setDrawerOpen(true); }}>
              <Plus size={13} strokeWidth={1.5} /> Log Entry
            </Button>
          ) : null
        }
      />

      <div className="px-6 py-2.5 border-b border-border bg-card flex flex-wrap items-center gap-3 flex-shrink-0">
        <span className="text-[12px] font-semibold text-foreground tracking-[-0.01em]">
          Payment Requisitions
        </span>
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

      {entryMode === "spreadsheet" ? (
        <div className="flex-1 overflow-hidden">
          <SpreadsheetEntryGrid
            projectId={projectId}
            selectedDate={selectedDate}
            onSaved={() => {
              loadEntries();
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
              renderActions={renderActions}
            />
          )}
        </div>
      )}

      <AddEntryDrawer
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); setEditEntry(null); }}
        projectId={projectId}
        editEntry={editEntry}
        selectedDate={selectedDate}
        allowSubmit={false}
        onSaved={() => {
          setDrawerOpen(false);
          setEditEntry(null);
          loadEntries();
          setRefreshKey((k) => k + 1);
        }}
      />

      <Dialog open={!!flagEntry} onOpenChange={() => { setFlagEntry(null); setFlagNote(""); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Flag Entry</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-[12px] text-muted-foreground">
              Flagging: <strong className="text-foreground">{flagEntry?.description}</strong>
            </p>
            <div className="space-y-1.5">
              <Label>Reason for flagging *</Label>
              <Textarea
                value={flagNote}
                onChange={(e) => setFlagNote(e.target.value)}
                placeholder="e.g. GST number is missing, invoice does not match the amount"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFlagEntry(null)}>Cancel</Button>
            <Button variant="destructive" disabled={!flagNote.trim()} onClick={handleFlag}>
              Flag Entry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
