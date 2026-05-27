"use client";

import { useEffect, useState } from "react";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetFooter,
} from "@/app/components/ui/sheet";
import { Button } from "@/app/components/ui/button";
import { Switch } from "@/app/components/ui/switch";
import { GripVertical, Lock } from "lucide-react";

export interface SectionRowMeta {
  id: string;
  display_name: string;
  tab_key: string;
  is_hidden: boolean;
  section_type: string;
  tab_order: number;
  section_order: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  sections: SectionRowMeta[];
  /** Persist visibility flips + new ordering to the server. */
  onSave: (sections: SectionRowMeta[]) => Promise<void>;
}

export function ManageSectionsPanel({ open, onClose, sections, onSave }: Props) {
  const [draft, setDraft] = useState<SectionRowMeta[]>(sections);
  const [dragId, setDragId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft([...sections].sort((a, b) =>
      a.tab_order - b.tab_order || a.section_order - b.section_order,
    ));
  }, [sections, open]);

  const toggle = (id: string) => {
    setDraft((d) => d.map((s) => s.id === id ? { ...s, is_hidden: !s.is_hidden } : s));
  };
  const onDragStart = (id: string) => (e: React.DragEvent) => {
    setDragId(id); e.dataTransfer.effectAllowed = "move";
  };
  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };
  const onDrop = (targetId: string) => (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragId || dragId === targetId) return;
    setDraft((d) => {
      const arr = [...d];
      const si = arr.findIndex((x) => x.id === dragId);
      const ti = arr.findIndex((x) => x.id === targetId);
      if (si < 0 || ti < 0) return d;
      const [m] = arr.splice(si, 1);
      arr.splice(ti, 0, m);
      return arr;
    });
    setDragId(null);
  };

  const save = async () => {
    setSaving(true);
    try {
      // Re-derive tab_order/section_order from the visible array order.
      // One section per tab_key (default workbook is already shaped this
      // way; multi-section tabs preserve their relative section_order).
      const next = draft.map((s, i) => ({ ...s, tab_order: i, section_order: s.section_order }));
      await onSave(next);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-[420px] sm:max-w-md flex flex-col">
        <SheetHeader>
          <SheetTitle>Manage Sections</SheetTitle>
        </SheetHeader>
        <p className="px-1 text-[12px] text-muted-foreground">
          Drag to reorder · toggle to show/hide tabs. Hidden tabs stay in the database
          so their layout persists.
        </p>
        <div className="flex-1 overflow-y-auto py-3 space-y-1">
          {draft.map((s) => {
            const isStandard = s.section_type !== "CUSTOM";
            return (
              <div
                key={s.id}
                draggable
                onDragStart={onDragStart(s.id)}
                onDragOver={onDragOver}
                onDrop={onDrop(s.id)}
                className="flex items-center gap-3 px-2 py-1.5 rounded hover:bg-secondary/40"
              >
                <GripVertical size={14} className="text-muted-foreground/50 cursor-grab flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] truncate">{s.display_name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {isStandard ? "Standard" : "Custom"} · {s.tab_key}
                  </p>
                </div>
                <Switch checked={!s.is_hidden} onCheckedChange={() => toggle(s.id)} />
                {isStandard && (
                  <span title="Standard section" className="text-muted-foreground/40">
                    <Lock size={11} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <SheetFooter className="flex-row gap-2 sm:justify-end">
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
