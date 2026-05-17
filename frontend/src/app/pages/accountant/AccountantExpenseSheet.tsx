import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { ExpenseSheetTable } from "@/app/components/shared/ExpenseSheetTable";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";
import { DateTimeline } from "@/app/components/shared/DateTimeline";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { Button } from "@/app/components/ui/button";
import { FileSpreadsheet } from "lucide-react";
import { todayISO } from "@/app/lib/formatters";
import { CATEGORIES, ENTRY_STATUSES } from "@/app/lib/constants";

interface Project { id: string; name: string; code: string }

export function AccountantExpenseSheet() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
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
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    params.set("date_from", selectedDate);
    params.set("date_to", selectedDate);
    params.set("limit", "200");
    api.get<{ entries: EntryRow[] }>(`/projects/${selectedProject}/entries?${params}`)
      .then((d) => setEntries(d.entries))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [selectedProject, statusFilter, categoryFilter, selectedDate]);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-5 py-4 border-b bg-white flex items-center justify-between gap-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-base font-semibold text-[#1A2B4A]">Expense Sheet</h1>
          {projects.length > 1 && (
            <Select value={selectedProject} onValueChange={setSelectedProject}>
              <SelectTrigger className="h-8 w-44 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {projects.length === 1 && <span className="text-sm text-gray-400">{projects[0]?.name}</span>}
        </div>
        <div className="flex items-center gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              {ENTRY_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
          {selectedProject && (
            <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5"
              onClick={() => navigate(`/projects/${selectedProject}/sheet/${selectedDate}`)}>
              <FileSpreadsheet size={13} /> View Sheet
            </Button>
          )}
        </div>
      </div>

      {/* Body: timeline + entries */}
      <div className="flex flex-1 overflow-hidden">
        {selectedProject && (
          <DateTimeline
            projectId={selectedProject}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
          />
        )}
        <div className="flex-1 overflow-y-auto bg-white">
          {loading ? (
            <div className="flex items-center justify-center h-32 text-gray-400 text-sm">Loading…</div>
          ) : (
            <ExpenseSheetTable
              entries={entries}
              stickyLeft={selectedProject ? "left-[27rem]" : "left-56"}
            />
          )}
        </div>
      </div>
    </div>
  );
}
