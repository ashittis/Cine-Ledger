"use client";

import { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  RadioGroup, RadioGroupItem,
} from "@/app/components/ui/radio-group";

interface Props {
  open: boolean;
  onClose: () => void;
  /** When set, the dialog defaults to saving this section. */
  sectionLabel?: string;
  /** Backend POST. Caller decides whether to send source_section_id or project_id
   *  based on the chosen scope. */
  onSave: (payload: { name: string; description?: string; scope: "section" | "workbook" }) => Promise<void>;
}

export function SaveTemplateDialog({ open, onClose, sectionLabel, onSave }: Props) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [scope, setScope] = useState<"section" | "workbook">(sectionLabel ? "section" : "workbook");
  const [busy, setBusy] = useState(false);

  const handle = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSave({ name: name.trim(), description: desc.trim() || undefined, scope });
      setName(""); setDesc("");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Save as Template</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Template Name</Label>
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Description (optional)</Label>
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Scope</Label>
            <RadioGroup value={scope} onValueChange={(v) => setScope(v as "section" | "workbook")}>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="section" id="scope-section" disabled={!sectionLabel} />
                <Label htmlFor="scope-section" className="text-[12px] cursor-pointer">
                  This section{sectionLabel ? ` (${sectionLabel})` : ""}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="workbook" id="scope-workbook" />
                <Label htmlFor="scope-workbook" className="text-[12px] cursor-pointer">
                  Entire workbook (all visible tabs)
                </Label>
              </div>
            </RadioGroup>
            <p className="text-[11px] text-muted-foreground">
              Templates capture structure only — amounts are not stored.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={handle} disabled={busy || !name.trim()}>
            {busy ? "Saving…" : "Save template"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
