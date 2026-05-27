"use client";

import { useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { api } from "@/app/lib/api";
import { Layers, FileText } from "lucide-react";

interface TemplateMeta {
  id: string;
  name: string;
  description: string | null;
  is_workbook: boolean;
  display_name: string | null;
  updated_at: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onApply: (templateId: string) => Promise<void>;
}

export function ApplyTemplateDialog({ open, onClose, onApply }: Props) {
  const [templates, setTemplates] = useState<TemplateMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api.get<TemplateMeta[]>("/movie-budget-templates")
      .then(setTemplates)
      .catch(() => setTemplates([]))
      .finally(() => setLoading(false));
  }, [open]);

  const handle = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      await onApply(selected);
      onClose();
      setSelected(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Apply Template</DialogTitle>
        </DialogHeader>
        <div className="py-2">
          {loading ? (
            <p className="text-center text-[12px] text-muted-foreground py-8">Loading…</p>
          ) : templates.length === 0 ? (
            <p className="text-center text-[12px] text-muted-foreground py-8">
              No templates yet. Save a section or workbook as a template first.
            </p>
          ) : (
            <div className="space-y-2 max-h-[60vh] overflow-y-auto">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelected(t.id)}
                  className={`w-full text-left p-3 border rounded-lg transition-colors ${
                    selected === t.id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-secondary/40"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {t.is_workbook ? (
                      <Layers size={14} className="mt-0.5 text-blue-600" />
                    ) : (
                      <FileText size={14} className="mt-0.5 text-muted-foreground" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[13px] truncate">{t.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {t.is_workbook ? "Workbook" : "Section"} ·
                        {" "}{new Date(t.updated_at).toLocaleDateString()}
                      </p>
                      {t.description && (
                        <p className="text-[12px] text-muted-foreground mt-1 line-clamp-2">{t.description}</p>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={handle} disabled={busy || !selected}>
            {busy ? "Applying…" : "Apply"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
