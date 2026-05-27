"use client";

// "+ Add column" dialog for the EditableSheet surfaces. Submits the full
// extra_columns list to PUT /projects/{pid}/extra-columns and returns the
// fresh list to the caller. Also exports a helper that turns an extra-column
// definition list into SheetColumn<R>[] reading/writing via row.extra[key].

import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { api } from "@/app/lib/api";
import { toast } from "sonner";
import { Button } from "@/app/components/ui/button";
import { useConfirm } from "@/app/context/ConfirmDialog";
import type { SheetColumn } from "@/app/components/shared/EditableSheet";

export type ExtraColumnTarget = "entries" | "budget_lines";
export type ExtraColumnKind = "text" | "number" | "formula";

export interface ExtraColumnDef {
  key: string;
  label: string;
  target: ExtraColumnTarget;
  kind: ExtraColumnKind;
  formula?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  target: ExtraColumnTarget;
  /** Full list across all targets — we send the merged list back unchanged
   * except for what changes on this surface. */
  current: ExtraColumnDef[];
  onSaved: (next: ExtraColumnDef[]) => void;
}

const slug = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");

export function AddColumnDialog({ open, onClose, projectId, target, current, onSaved }: Props) {
  const confirm = useConfirm();
  const [label, setLabel] = useState("");
  const [key, setKey] = useState("");
  const [kind, setKind] = useState<ExtraColumnKind>("text");
  const [formula, setFormula] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const mine = current.filter((c) => c.target === target);
  const autoKey = key.trim() || slug(label);

  const submit = async () => {
    const k = autoKey;
    if (!k || !k.replace(/_/g, "").match(/^[a-z0-9]+$/)) {
      toast.error("Key must be alphanumeric/underscore (e.g. remarks_2)");
      return;
    }
    if (!label.trim()) { toast.error("Label is required"); return; }
    if (kind === "formula" && !formula.trim()) {
      toast.error("Formula columns need a formula (e.g. =I*18%)");
      return;
    }
    if (current.some((c) => c.target === target && c.key === k)) {
      toast.error(`Column "${k}" already exists on this surface`);
      return;
    }
    const next: ExtraColumnDef[] = [
      ...current,
      { key: k, label: label.trim(), target, kind, ...(kind === "formula" ? { formula: formula.trim() } : {}) },
    ];
    setSaving(true);
    try {
      const res = await api.put<{ extra_columns: ExtraColumnDef[] }>(
        `/projects/${projectId}/extra-columns`,
        { extra_columns: next },
      );
      onSaved(res.extra_columns ?? next);
      toast.success(`Added "${label.trim()}"`);
      setLabel(""); setKey(""); setKind("text"); setFormula("");
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Could not add column");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (col: ExtraColumnDef) => {
    const ok = await confirm({
      title: `Remove column "${col.label}"?`,
      description: "Row values for this column stay in the database until the next save. The column header will be removed from the sheet.",
      confirmLabel: "Remove column",
    });
    if (!ok) return;
    const next = current.filter((c) => !(c.target === col.target && c.key === col.key));
    setSaving(true);
    try {
      const res = await api.put<{ extra_columns: ExtraColumnDef[] }>(
        `/projects/${projectId}/extra-columns`,
        { extra_columns: next },
      );
      onSaved(res.extra_columns ?? next);
      toast.success(`Removed "${col.label}"`);
    } catch (err: any) {
      toast.error(err?.message || "Could not remove column");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center">
      <div className="bg-white rounded-xl shadow-xl w-[480px] max-w-[95vw] p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-foreground">Custom columns</h3>
          <button className="p-1 rounded hover:bg-gray-100" onClick={onClose}><X size={16} /></button>
        </div>

        {mine.length > 0 && (
          <div className="mb-4 max-h-32 overflow-auto border rounded-md divide-y">
            {mine.map((c) => (
              <div key={c.key} className="flex items-center justify-between px-3 py-1.5 text-xs">
                <div>
                  <span className="font-medium text-foreground">{c.label}</span>
                  <span className="ml-2 text-gray-400 font-mono">{c.key}</span>
                  <span className="ml-2 text-gray-400">·</span>
                  <span className="ml-1 text-gray-500">{c.kind}{c.formula ? ` ${c.formula}` : ""}</span>
                </div>
                <button
                  onClick={() => remove(c)} disabled={saving}
                  className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50"
                  title="Remove column"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-medium text-gray-500 mb-1">Label</label>
            <input
              className="w-full px-2.5 py-1.5 text-sm border rounded outline-none focus:ring-2 focus:ring-primary/30"
              placeholder="e.g. Remarks"
              value={label}
              onChange={(e) => { setLabel(e.target.value); if (!key) setKey(slug(e.target.value)); }}
            />
          </div>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-[11px] font-medium text-gray-500 mb-1">Key (auto)</label>
              <input
                className="w-full px-2.5 py-1.5 text-sm border rounded font-mono outline-none focus:ring-2 focus:ring-primary/30"
                value={autoKey}
                onChange={(e) => setKey(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-gray-500 mb-1">Kind</label>
              <select
                value={kind} onChange={(e) => setKind(e.target.value as ExtraColumnKind)}
                className="px-2.5 py-1.5 text-sm border rounded outline-none focus:ring-2 focus:ring-primary/30"
              >
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="formula">Formula</option>
              </select>
            </div>
          </div>
          {kind === "formula" && (
            <div>
              <label className="block text-[11px] font-medium text-gray-500 mb-1">
                Formula (Excel-style, e.g. =I*18% or =I+J)
              </label>
              <input
                className="w-full px-2.5 py-1.5 text-sm border rounded font-mono outline-none focus:ring-2 focus:ring-primary/30"
                placeholder="=I*18%"
                value={formula}
                onChange={(e) => setFormula(e.target.value)}
              />
              <p className="mt-1 text-[11px] text-gray-400">
                Bare column letters refer to the same row. Use letters from the sheet header (A, B, C…).
              </p>
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" disabled={saving || !label.trim()}
            className="bg-primary hover:bg-primary-hover gap-1"
            onClick={submit}>
            <Plus size={14} /> {saving ? "Saving…" : "Add column"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Convert extra-column defs (already filtered to a target) into SheetColumns
 * that read/write `row.extra[key]`. */
export function extraColumnsToSheetCols<R extends { extra?: Record<string, unknown> }>(
  defs: ExtraColumnDef[],
): SheetColumn<R>[] {
  return defs.map((d) => {
    if (d.kind === "formula") {
      return {
        key: `extra:${d.key}`,
        header: d.label,
        type: "computed" as const,
        width: 140,
        formula: d.formula ?? "",
        format: (v: number | null) => (v === null ? "—" : String(v)),
      };
    }
    return {
      key: `extra:${d.key}`,
      header: d.label,
      type: d.kind, // "text" | "number"
      width: 140,
      placeholder: d.kind === "number" ? "0" : "Type…",
    };
  });
}
