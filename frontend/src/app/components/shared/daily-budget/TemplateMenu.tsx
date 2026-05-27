"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { Switch } from "@/app/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/app/components/ui/select";
import { toast } from "sonner";
import { Sparkles, Save, BookOpen } from "lucide-react";
import { api } from "@/app/lib/api";

interface TemplateListItem {
  id: string;
  template_name: string;
  description: string | null;
  is_system: boolean;
  owner_user_id: string | null;
  row_count: number;
  created_at: string;
  updated_at: string;
}

interface EstimatedBudgetOut {
  schedule_id: string;
  grand_estimated: number;
  grand_given: number;
  grand_remaining: number;
}

// ── "Save as Template" dialog ────────────────────────────────────────────

interface SaveProps {
  open: boolean;
  onClose: () => void;
  scheduleId: string;
  /** Default template name (e.g. the schedule's current name). */
  suggestedName?: string;
  /** Called with the created template id after a successful save. */
  onSaved?: (templateId: string) => void;
}

export function SaveAsTemplateDialog({
  open, onClose, scheduleId, suggestedName, onSaved,
}: SaveProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(suggestedName ?? "");
      setDescription("");
    }
  }, [open, suggestedName]);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const created = await api.post<{ id: string }>(
        `/estimated-budget-templates`,
        {
          template_name: trimmed,
          description: description.trim() || null,
          source_schedule_id: scheduleId,
        },
      );
      toast.success(`Template "${trimmed}" saved`);
      onSaved?.(created.id);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Save as Template</DialogTitle>
          <DialogDescription>
            Captures the current row structure (sections + descriptions +
            amounts). Daily-sheet history is not included. Apply to a new
            schedule from the <strong>Apply Template</strong> picker.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2 space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">Template Name</Label>
            <Input
              autoFocus value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Hyderabad Schedule (June 2026)"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Description (optional)</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. SRSP rate card, 5-week Hyderabad shoot baseline"
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={handleSave} disabled={busy || !name.trim()}>
            <Save size={12} /> {busy ? "Saving…" : "Save Template"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── "Apply Template" picker ──────────────────────────────────────────────
//
// Two modes:
//   - applyMode="empty"     — used by the New Schedule dialog. No overwrite
//                              toggle; the picker just hands an id back.
//   - applyMode="overwrite" — used on the Estimated Budget tab. Asks
//                              whether to replace existing rows.

interface ApplyProps {
  open: boolean;
  onClose: () => void;
  applyMode: "empty" | "overwrite";
  projectId?: string;
  scheduleId?: string;
  /** When applyMode==="empty", we hand the templateId to the parent and
   *  let it apply after creating the schedule. */
  onPicked?: (templateId: string) => void;
  /** When applyMode==="overwrite", we apply directly and notify on success. */
  onApplied?: () => void;
}

export function ApplyTemplateDialog({
  open, onClose, applyMode, projectId, scheduleId, onPicked, onApplied,
}: ApplyProps) {
  const [templates, setTemplates] = useState<TemplateListItem[] | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setTemplates(null);
    try {
      const list = await api.get<TemplateListItem[]>(
        `/estimated-budget-templates`, { fresh: true },
      );
      setTemplates(list);
      setSelectedId(list[0]?.id ?? "");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load templates");
      setTemplates([]);
    }
  }, []);

  useEffect(() => {
    if (open) {
      load();
      setOverwrite(false);
    }
  }, [open, load]);

  const handleApply = async () => {
    if (!selectedId) return;
    if (applyMode === "empty") {
      onPicked?.(selectedId);
      onClose();
      return;
    }
    if (!projectId || !scheduleId) return;
    setBusy(true);
    try {
      await api.post<EstimatedBudgetOut>(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/estimated-budget/apply-template`,
        { template_id: selectedId, overwrite },
      );
      toast.success("Template applied");
      onApplied?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Apply failed");
    } finally {
      setBusy(false);
    }
  };

  const selected = templates?.find((t) => t.id === selectedId);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Apply Template</DialogTitle>
          <DialogDescription>
            Inserts a saved row structure into this schedule. System
            templates ship with the app; user templates appear here once
            saved via <strong>Save as Template</strong>.
          </DialogDescription>
        </DialogHeader>
        <div className="py-2 space-y-3">
          {templates === null ? (
            <p className="text-[11px] text-muted-foreground">Loading…</p>
          ) : templates.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No templates available.</p>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Template</Label>
                <Select value={selectedId} onValueChange={setSelectedId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Pick a template…" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        <span className="inline-flex items-center gap-1.5">
                          {t.is_system && (
                            <Sparkles size={10} className="text-amber-600" />
                          )}
                          {!t.is_system && (
                            <BookOpen size={10} className="text-muted-foreground" />
                          )}
                          <span>{t.template_name}</span>
                          <span className="text-muted-foreground/70 text-[10px]">
                            ({t.row_count} rows)
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selected?.description && (
                  <p className="text-[11px] text-muted-foreground italic mt-1">
                    {selected.description}
                  </p>
                )}
              </div>

              {applyMode === "overwrite" && (
                <div className="flex items-center justify-between border border-border rounded-md px-3 py-2">
                  <div>
                    <Label className="text-[12px]">Replace existing rows</Label>
                    <p className="text-[10px] text-muted-foreground">
                      Soft-deletes the current Estimated Budget rows before
                      inserting the template's. Daily-row links to deleted
                      rows are preserved for audit but no longer contribute
                      to GIVEN.
                    </p>
                  </div>
                  <Switch checked={overwrite} onCheckedChange={setOverwrite} />
                </div>
              )}
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={handleApply} disabled={busy || !selectedId}>
            {busy ? "Applying…" : "Apply"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
