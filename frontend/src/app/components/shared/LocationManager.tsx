"use client";

import { useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { ProjectLocation } from "@/app/hooks/useProjectLocations";

interface Props {
  open: boolean;
  onClose: () => void;
  initial: ProjectLocation[];
  onSave: (next: ProjectLocation[]) => Promise<unknown>;
}

const blank = (): ProjectLocation => ({
  name: "", shoot_days: 0, light_days: 0, travel_days: 0, break_days: 0,
});

export function LocationManager({ open, onClose, initial, onSave }: Props) {
  const [rows, setRows] = useState<ProjectLocation[]>(initial);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setRows(initial.length ? initial : [blank()]);
  }, [open, initial]);

  const update = (i: number, patch: Partial<ProjectLocation>) =>
    setRows((r) => r.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  const remove = (i: number) => setRows((r) => r.filter((_, idx) => idx !== i));
  const add = () => setRows((r) => [...r, blank()]);

  const handleSave = async () => {
    // Drop blank rows on save.
    const cleaned = rows.filter((r) => r.name.trim());
    const names = cleaned.map((r) => r.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) {
      toast.error("Duplicate location name");
      return;
    }
    setSaving(true);
    try {
      await onSave(cleaned);
      toast.success("Locations saved");
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Shoot Locations & Day Counts</DialogTitle>
        </DialogHeader>
        <div className="space-y-2">
          <div className="grid grid-cols-[1fr_70px_70px_70px_70px_36px] gap-2 text-[10px] uppercase tracking-wide text-muted-foreground px-1">
            <span>Name</span>
            <span className="text-right">Shoot</span>
            <span className="text-right">Light</span>
            <span className="text-right">Travel</span>
            <span className="text-right">Break</span>
            <span />
          </div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_70px_70px_70px_70px_36px] gap-2 items-center">
              <Input
                value={r.name}
                onChange={(e) => update(i, { name: e.target.value })}
                placeholder="e.g. Hyderabad"
                className="h-8 text-[13px]"
              />
              {(["shoot_days", "light_days", "travel_days", "break_days"] as const).map((f) => (
                <Input
                  key={f}
                  type="number"
                  min={0}
                  value={r[f]}
                  onChange={(e) => update(i, { [f]: Number(e.target.value) || 0 } as Partial<ProjectLocation>)}
                  className="h-8 text-[13px] text-right tabular-nums"
                />
              ))}
              <button
                onClick={() => remove(i)}
                className="h-8 w-8 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive inline-flex items-center justify-center"
                title="Remove location"
              >
                <Trash2 size={14} strokeWidth={1.5} />
              </button>
            </div>
          ))}
          <Button variant="outline" size="sm" className="gap-1.5" onClick={add}>
            <Plus size={13} strokeWidth={1.5} /> Add location
          </Button>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={saving} onClick={handleSave}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
