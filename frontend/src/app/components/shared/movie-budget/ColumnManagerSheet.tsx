"use client";

import { useEffect, useState } from "react";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetFooter,
} from "@/app/components/ui/sheet";
import { Button } from "@/app/components/ui/button";
import { Switch } from "@/app/components/ui/switch";
import { Input } from "@/app/components/ui/input";
import { Trash2, GripVertical, Plus, Lock } from "lucide-react";
import { AddColumnDialog, type NewColumn } from "./AddColumnDialog";
import type { MBColumnDef } from "./MovieBudgetSection";

interface Props {
  open: boolean;
  onClose: () => void;
  columns: MBColumnDef[];
  onSave: (next: MBColumnDef[]) => Promise<void>;
}

/** Per-section column manager. Toggle visibility, drag-reorder, rename in
 *  place, delete custom columns, add new custom column. Standard columns
 *  (key not starting with `custom_`) cannot be deleted — only hidden. */
export function ColumnManagerSheet({ open, onClose, columns, onSave }: Props) {
  const [draft, setDraft] = useState<MBColumnDef[]>(columns);
  const [adding, setAdding] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { setDraft(columns); }, [columns, open]);

  const toggleVisible = (key: string) => {
    setDraft((cs) => cs.map((c) =>
      c.key === key ? { ...c, visible: c.visible === false ? true : false } : c,
    ));
  };
  const rename = (key: string, label: string) => {
    setDraft((cs) => cs.map((c) => c.key === key ? { ...c, label } : c));
  };
  const remove = (key: string) => {
    setDraft((cs) => cs.filter((c) => c.key !== key));
  };
  const add = (col: NewColumn) => {
    const isFormula = col.type === "formula";
    const storedType: MBColumnDef["type"] = isFormula ? "currency" : (col.type as MBColumnDef["type"]);
    setDraft((cs) => [...cs, {
      key: col.key, label: col.label,
      // Formula columns map to "currency" display + computed flag.
      type: storedType,
      visible: true,
      editable: !isFormula,
      computed: isFormula,
      formula: isFormula ? col.formula : undefined,
      select_options: col.select_options,
      width: col.type === "currency" ? 120 : col.type === "number" ? 100 : 180,
    } as MBColumnDef]);
  };

  const onDragStart = (k: string) => (e: React.DragEvent) => {
    setDragKey(k); e.dataTransfer.effectAllowed = "move";
  };
  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };
  const onDrop = (targetKey: string) => (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragKey || dragKey === targetKey) return;
    setDraft((cs) => {
      const arr = [...cs];
      const si = arr.findIndex((c) => c.key === dragKey);
      const ti = arr.findIndex((c) => c.key === targetKey);
      if (si < 0 || ti < 0) return cs;
      const [m] = arr.splice(si, 1);
      arr.splice(ti, 0, m);
      return arr;
    });
    setDragKey(null);
  };

  const save = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-[420px] sm:max-w-md flex flex-col">
        <SheetHeader>
          <SheetTitle>Manage Columns</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto py-3 space-y-1">
          {draft.map((c) => {
            const isCustom = c.key.startsWith("custom_");
            const isStandard = !isCustom;
            return (
              <div
                key={c.key}
                draggable
                onDragStart={onDragStart(c.key)}
                onDragOver={onDragOver}
                onDrop={onDrop(c.key)}
                className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-secondary/40"
              >
                <GripVertical size={14} className="text-muted-foreground/50 cursor-grab flex-shrink-0" />
                <Input
                  value={c.label}
                  onChange={(e) => rename(c.key, e.target.value)}
                  className="h-7 text-[12px]"
                />
                <Switch
                  checked={c.visible !== false}
                  onCheckedChange={() => toggleVisible(c.key)}
                />
                {isCustom ? (
                  <button
                    onClick={() => remove(c.key)}
                    className="h-6 w-6 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 inline-flex items-center justify-center"
                    title="Delete custom column"
                  >
                    <Trash2 size={12} />
                  </button>
                ) : (
                  <span
                    className="h-6 w-6 inline-flex items-center justify-center text-muted-foreground/40"
                    title="Standard column — can't be deleted"
                  >
                    <Lock size={11} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <SheetFooter className="flex-row gap-2 sm:justify-between">
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus size={13} /> Add column
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </SheetFooter>

        <AddColumnDialog
          open={adding}
          onClose={() => setAdding(false)}
          existingKeys={new Set(draft.map((c) => c.key))}
          onAdd={add}
        />
      </SheetContent>
    </Sheet>
  );
}
