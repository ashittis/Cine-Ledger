"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import {
  CalendarRange, ChevronLeft, Edit2, Trash2, ListOrdered, Receipt, FileSpreadsheet,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { ScheduleIndexTab } from "@/app/components/shared/daily-budget/ScheduleIndexTab";
import { EstimatedBudgetTab } from "@/app/components/shared/daily-budget/EstimatedBudgetTab";
import { DailySheetsTab } from "@/app/components/shared/daily-budget/DailySheetsTab";
import { NewScheduleDialog } from "@/app/components/shared/daily-budget/NewScheduleDialog";
import { SCHEDULE_EDIT_ROLES } from "@/app/lib/roles";
import { useProjectStream } from "@/app/hooks/useProjectStream";
import type { ScheduleDetail } from "@/app/components/shared/daily-budget/ShootScheduleGrid";

interface ScheduleMeta { id: string; project_id: string; schedule_name: string; location?: string | null; }

export function ShootSchedulePage() {
  const { user } = useAuth();
  const router = useRouter();
  const { projectId, scheduleId } = useParams() as {
    projectId: string; scheduleId: string;
  };
  const roleSeg = user?.role === "accounts_team" ? "accounts-team" : "accountant";
  const backHref = `/${roleSeg}/projects/${projectId}/daily-budget`;
  const canEditSchedule = !!user && SCHEDULE_EDIT_ROLES.has(user.role);

  const [meta, setMeta] = useState<ScheduleMeta | null>(null);
  const [detail, setDetail] = useState<ScheduleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [newScheduleOpen, setNewScheduleOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"index" | "estimated" | "daily">("estimated");
  // Per-tab dirty trackers — children call onDirtyChange. Refs so the tab
  // onValueChange handler reads the latest without re-binding every keystroke.
  const estimatedDirtyRef = useRef(false);
  const dailyDirtyRef = useRef(false);
  // Pending tab-swap deferred while user confirms in an AlertDialog.
  const [pendingTabSwap, setPendingTabSwap] = useState<typeof activeTab | null>(null);

  const load = useCallback(async () => {
    if (!projectId || !scheduleId) return;
    setLoading(true);
    try {
      const d = await api.get<ScheduleDetail>(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/days`,
        { fresh: true },
      );
      setDetail(d);
      setMeta(d.schedule);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load schedule");
      router.replace(backHref);
    } finally {
      setLoading(false);
    }
  }, [projectId, scheduleId, router, backHref]);

  useEffect(() => { load(); }, [load]);

  // SSE: refetch this page's schedule meta + days when ANY estimated-budget
  // event fires for the same schedule. Catches schedule rename/location
  // updates (from PATCH) and day lock/unlock events without a manual
  // reload. Daily-sheet save events also refresh `actual_total` here.
  useProjectStream(
    projectId, "estimated-budget",
    useCallback((ev) => {
      const evScheduleId = (ev as unknown as { schedule_id?: string }).schedule_id;
      if (evScheduleId && evScheduleId !== scheduleId) return;
      void (async () => {
        try {
          const d = await api.get<ScheduleDetail>(
            `/projects/${projectId}/shoot-schedules/${scheduleId}/days`,
            { fresh: true },
          );
          setDetail(d);
          setMeta(d.schedule);
        } catch { /* soft-fail; next user action retries */ }
      })();
    }, [projectId, scheduleId]),
  );

  // Tab swap with dirty guard. Children call onDirtyChange to keep the
  // refs current; if neither tab is dirty we swap immediately.
  const requestTabSwap = useCallback((next: typeof activeTab) => {
    if (next === activeTab) return;
    const dirty =
      (activeTab === "estimated" && estimatedDirtyRef.current) ||
      (activeTab === "daily" && dailyDirtyRef.current);
    if (dirty) {
      setPendingTabSwap(next);
    } else {
      setActiveTab(next);
    }
  }, [activeTab]);

  const refresh = useCallback(async () => {
    if (!projectId || !scheduleId) return;
    try {
      const d = await api.get<ScheduleDetail>(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/days`,
        { fresh: true },
      );
      setDetail(d);
      setMeta(d.schedule);
    } catch {
      // soft-fail — next user action retries
    }
  }, [projectId, scheduleId]);

  const handleRename = async () => {
    const trimmed = renameValue.trim();
    if (!trimmed || !meta) return;
    try {
      await api.patch(
        `/projects/${projectId}/shoot-schedules/${scheduleId}`,
        { schedule_name: trimmed },
      );
      setMeta({ ...meta, schedule_name: trimmed });
      toast.success("Renamed");
      setRenameOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rename failed");
    }
  };

  const handleDelete = async () => {
    try {
      await api.delete(`/projects/${projectId}/shoot-schedules/${scheduleId}`);
      toast.success("Schedule deleted");
      router.push(backHref);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
      setDeleteOpen(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col h-full">
        <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />
        <div className="flex items-center justify-center flex-1 text-muted-foreground text-[12px]">
          Loading schedule…
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />

      <div className="px-6 py-3 border-b border-border bg-card flex items-center gap-3 flex-shrink-0">
        <button
          onClick={() => router.push(backHref)}
          className="flex items-center gap-1 h-7 px-2 -ml-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors flex-shrink-0"
          title="Back to all schedules"
        >
          <ChevronLeft size={14} /> All Schedules
        </button>
        <CalendarRange size={14} className="text-muted-foreground" />
        <h1 className="text-[14px] font-semibold tracking-[-0.01em] truncate">
          {meta?.schedule_name || "Schedule"}
        </h1>
        {detail && (
          <span className="text-[11px] text-muted-foreground">
            · {detail.days.length} day{detail.days.length !== 1 ? "s" : ""}
          </span>
        )}
        {canEditSchedule && (
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => setNewScheduleOpen(true)}
              title="Start a new schedule (e.g. a second 10-day shoot block)"
            >
              <Plus size={12} /> New Schedule
            </Button>
            <Button
              size="sm" variant="outline"
              onClick={() => {
                setRenameValue(meta?.schedule_name || "");
                setRenameOpen(true);
              }}
            >
              <Edit2 size={12} /> Rename
            </Button>
            <Button
              size="sm" variant="outline"
              onClick={() => setDeleteOpen(true)}
              className="text-destructive hover:text-destructive"
            >
              <Trash2 size={12} /> Delete
            </Button>
          </div>
        )}
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => requestTabSwap(v as typeof activeTab)}
        className="flex-1 flex flex-col min-h-0"
      >
        <div className="sticky top-0 z-30 border-b border-border bg-card flex-shrink-0">
          <TabsList className="px-6 h-10 bg-card rounded-none border-b border-transparent gap-1">
            <TabsTrigger value="index" className="text-[12px]">
              <ListOrdered size={12} className="mr-1" /> Schedule Index
            </TabsTrigger>
            <TabsTrigger value="estimated" className="text-[12px]">
              <Receipt size={12} className="mr-1" /> Estimated Budget
            </TabsTrigger>
            <TabsTrigger value="daily" className="text-[12px]">
              <FileSpreadsheet size={12} className="mr-1" /> Daily Sheets
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="index" className="m-0 flex-1 min-h-0 overflow-y-auto">
          {detail && (
            <ScheduleIndexTab
              projectId={projectId}
              scheduleId={scheduleId}
              days={detail.days}
              canEdit={canEditSchedule}
            />
          )}
        </TabsContent>

        <TabsContent value="estimated" className="m-0 flex-1 min-h-0 flex flex-col">
          <EstimatedBudgetTab
            projectId={projectId}
            scheduleId={scheduleId}
            initialLocation={meta?.location ?? ""}
            onLocationSaved={(loc) => setMeta((prev) => prev ? { ...prev, location: loc } : prev)}
            onDirtyChange={(d) => { estimatedDirtyRef.current = d; }}
          />
        </TabsContent>

        <TabsContent value="daily" className="m-0 flex-1 min-h-0 flex flex-col">
          {detail && (
            <DailySheetsTab
              projectId={projectId}
              scheduleId={scheduleId}
              days={detail.days}
              onDayAdded={refresh}
              onDirtyChange={(d) => { dailyDirtyRef.current = d; }}
            />
          )}
        </TabsContent>
      </Tabs>

      <NewScheduleDialog
        open={newScheduleOpen}
        onClose={() => setNewScheduleOpen(false)}
        projectId={projectId}
        roleSeg={roleSeg as "accountant" | "accounts_team"}
      />

      <Dialog open={renameOpen} onOpenChange={(o) => !o && setRenameOpen(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename Schedule</DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-2">
            <Label className="text-xs">Schedule Name</Label>
            <Input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleRename(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameOpen(false)}>Cancel</Button>
            <Button onClick={handleRename} disabled={!renameValue.trim()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this schedule?</AlertDialogTitle>
            <AlertDialogDescription>
              All shoot days and the Estimated Budget will be removed. Locked
              days cannot be deleted — unlock them first.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Tab-swap guard. Children report dirty state via onDirtyChange;
          if the user tries to switch tabs while dirty we block until they
          either save (in-tab) and try again, or discard explicitly. */}
      <AlertDialog open={!!pendingTabSwap} onOpenChange={(o) => !o && setPendingTabSwap(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>
              The current tab has unsaved edits. Save them first (use the
              Save button in this tab) — switching now will lose them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const next = pendingTabSwap;
                setPendingTabSwap(null);
                if (next) setActiveTab(next);
              }}
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              Discard & switch
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
