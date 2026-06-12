"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { Plus, BookOpen } from "lucide-react";
import { toast } from "sonner";
import { ApplyTemplateDialog } from "./TemplateMenu";

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** The role's URL segment (e.g. "accountant", "accounts-team") — used to
   *  build the per-role route prefix. Use roleSegFor(user.role). */
  roleSeg: string;
  /** Optional: called after creation (e.g. so a list page can refresh). */
  onCreated?: () => void;
}

/**
 * Shared "+ New Schedule" dialog used by both the schedules landing page
 * and the per-schedule page header. Captures the same two-step flow that
 * shipped in Phase 3:
 *
 *   1. Take a name.
 *   2. Either create + route, OR create + open the ApplyTemplateDialog,
 *      apply the chosen template into the new schedule, then route.
 *
 * Lifting this here means the schedule header's "+ New Schedule" button
 * gets the same template-picker affordance as the landing page without
 * duplicating ~80 lines of state.
 */
export function NewScheduleDialog({
  open, onClose, projectId, roleSeg, onCreated,
}: Props) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [pendingScheduleId, setPendingScheduleId] = useState<string | null>(null);

  const routeTo = useCallback((scheduleId: string) => {
    router.push(`/${roleSeg}/projects/${projectId}/daily-budget/${scheduleId}`);
  }, [router, roleSeg, projectId]);

  const handleClose = useCallback(() => {
    if (creating) return;
    setNewName("");
    onClose();
  }, [creating, onClose]);

  const handleCreate = useCallback(async (withTemplate: boolean) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setCreating(true);
    try {
      const created = await api.post<{ id: string }>(
        `/projects/${projectId}/shoot-schedules`,
        { schedule_name: trimmed },
      );
      toast.success("Schedule created");
      onCreated?.();
      setNewName("");
      onClose();
      if (withTemplate) {
        setPendingScheduleId(created.id);
        setTemplatePickerOpen(true);
      } else {
        routeTo(created.id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Create failed");
    } finally {
      setCreating(false);
    }
  }, [newName, projectId, onCreated, onClose, routeTo]);

  const handleTemplatePicked = useCallback(async (templateId: string) => {
    if (!pendingScheduleId) return;
    try {
      await api.post(
        `/projects/${projectId}/shoot-schedules/${pendingScheduleId}/estimated-budget/apply-template`,
        { template_id: templateId, overwrite: true },
      );
      toast.success("Template applied to new schedule");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Apply failed");
    } finally {
      const sid = pendingScheduleId;
      setPendingScheduleId(null);
      routeTo(sid);
    }
  }, [pendingScheduleId, projectId, routeTo]);

  const handleTemplatePickerClose = useCallback(() => {
    // Closing without picking still routes — the schedule was created.
    setTemplatePickerOpen(false);
    if (pendingScheduleId) {
      const sid = pendingScheduleId;
      setPendingScheduleId(null);
      routeTo(sid);
    }
  }, [pendingScheduleId, routeTo]);

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && handleClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Schedule</DialogTitle>
            <DialogDescription>
              Each schedule has its own Estimated Budget and Daily Sheets.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label className="text-xs">Schedule Name</Label>
            <Input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newName.trim() && !creating) handleCreate(false);
              }}
              placeholder="Hyderabad Schedule"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Start with the default 8-section template, or pick a saved
              template after creating.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={handleClose} disabled={creating}>
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={() => handleCreate(true)}
              disabled={creating || !newName.trim()}
              title="Create the schedule, then pick a template to apply"
            >
              <BookOpen size={12} /> Create + pick template
            </Button>
            <Button onClick={() => handleCreate(false)} disabled={creating || !newName.trim()}>
              <Plus size={12} /> {creating ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ApplyTemplateDialog
        open={templatePickerOpen}
        onClose={handleTemplatePickerClose}
        applyMode="empty"
        onPicked={handleTemplatePicked}
      />
    </>
  );
}
