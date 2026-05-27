"use client";

import { useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { api } from "@/app/lib/api";
import { Layers, FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";

export interface BudgetTemplateSummary {
  id: string;
  name: string;
  description: string;
  version: string;
  is_default: boolean;
}

interface Props {
  open: boolean;
  projectId: string;
  onSeeded: () => void;
  onClose: () => void;
}

/**
 * Shown on first visit to an empty Total Movie Budget. Two paths:
 *  - Start from a template (default: SVC Standard) — pre-fills 100+ rows
 *    grouped into tabs, all editable.
 *  - Blank canvas — keeps the page empty, user adds heads manually.
 */
export function TemplatePickerDialog({ open, projectId, onSeeded, onClose }: Props) {
  const [templates, setTemplates] = useState<BudgetTemplateSummary[]>([]);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    if (!open) return;
    api.get<BudgetTemplateSummary[]>("/budget-templates")
      .then((data) => setTemplates(data ?? []))
      .catch(() => setTemplates([]));
  }, [open]);

  const seed = async (templateId: string) => {
    setSeeding(true);
    try {
      await api.post(`/projects/${projectId}/seed-from-template`, { template_id: templateId });
      toast.success("Budget template loaded");
      onSeeded();
    } catch (e: any) {
      toast.error(e?.message || "Could not seed budget");
    } finally {
      setSeeding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !seeding && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Set up the movie budget</DialogTitle>
          <DialogDescription>
            Start from a template to skip the typing, or build it from scratch.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {templates.map((t) => (
            <button
              key={t.id}
              disabled={seeding}
              onClick={() => seed(t.id)}
              className="w-full text-left rounded-lg border border-border bg-card hover:bg-secondary/40 p-4 transition-colors disabled:opacity-60"
            >
              <div className="flex items-center gap-2">
                <Layers size={16} className="text-primary" />
                <span className="font-semibold text-foreground">{t.name}</span>
                <span className="text-[10px] uppercase tracking-wide bg-primary/10 text-primary rounded px-1.5 py-0.5">
                  v{t.version}
                </span>
                {t.is_default && (
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Recommended
                  </span>
                )}
              </div>
              <p className="text-[12px] text-muted-foreground mt-1.5 leading-relaxed">
                {t.description}
              </p>
            </button>
          ))}
          <button
            disabled={seeding}
            onClick={onClose}
            className="w-full text-left rounded-lg border border-dashed border-border bg-card hover:bg-secondary/40 p-4 transition-colors disabled:opacity-60"
          >
            <div className="flex items-center gap-2">
              <FileSpreadsheet size={16} className="text-muted-foreground" />
              <span className="font-semibold text-foreground">Blank canvas</span>
            </div>
            <p className="text-[12px] text-muted-foreground mt-1.5">
              Start with an empty sheet. Add heads, sub-heads, and particulars one at a time.
            </p>
          </button>
        </div>
        {seeding && (
          <DialogFooter>
            <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <Loader2 size={14} className="animate-spin" /> Seeding budget rows…
            </div>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
