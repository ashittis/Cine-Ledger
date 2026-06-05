"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { api } from "@/app/lib/api";
import { ExpenseSheetTable } from "@/app/components/shared/ExpenseSheetTable";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";
import { DateStripNav } from "@/app/components/shared/DateStripNav";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { todayISO } from "@/app/lib/formatters";
import { CATEGORIES } from "@/app/lib/constants";
import { Banknote } from "lucide-react";

interface Project { id: string; name: string; code: string }

export function EPExpenseSheet() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get<Project[]>("/projects").then((data) => {
      setProjects(data);
      if (data.length > 0) setSelectedProject(data[0].id);
    }).catch(() => {});
  }, []);

  const loadEntries = useCallback(() => {
    if (!selectedProject) return;
    setLoading(true);
    const params = new URLSearchParams();
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    params.set("date_from", selectedDate);
    params.set("date_to", selectedDate);
    params.set("limit", "200");
    api.get<{ entries: EntryRow[] }>(`/projects/${selectedProject}/entries?${params}`)
      .then((d) => setEntries(d.entries))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [selectedProject, categoryFilter, selectedDate]);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-3 border-b border-border bg-card flex flex-wrap items-center gap-3 flex-shrink-0">
        <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">Payment Requisitions</h1>
        {projects.length > 1 && (
          <Select value={selectedProject} onValueChange={setSelectedProject}>
            <SelectTrigger className="h-8 w-52 text-[12px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {projects.length === 1 && (
          <span className="text-[13px] text-muted-foreground">{projects[0]?.name}</span>
        )}
        {selectedProject && (
          <DateStripNav
            projectId={selectedProject}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
          />
        )}
        <div className="ml-auto flex items-center gap-2">
          {selectedProject && (
            <Link
              href={`/ep/projects/${selectedProject}/cash-ledger`}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-border text-[12px] text-foreground hover:bg-secondary transition-colors"
              title="View this project's Cashier↔Accountant cash float ledger (read-only)"
            >
              <Banknote size={13} strokeWidth={1.5} /> Cash Ledger
            </Link>
          )}
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-8 w-48 text-[12px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Body: entries */}
      <div className="flex-1 overflow-y-auto bg-card">
        {loading ? (
          <div className="flex items-center justify-center h-32 text-muted-foreground text-[12px]">Loading…</div>
        ) : (
          <ExpenseSheetTable entries={entries} />
        )}
      </div>
    </div>
  );
}
