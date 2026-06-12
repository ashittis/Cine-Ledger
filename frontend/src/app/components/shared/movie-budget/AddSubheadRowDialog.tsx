"use client";

import { useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";

interface Props {
  open: boolean;
  onClose: () => void;
  /** The head of expense the new sub-head is created under. */
  head: string;
  /** Called with the trimmed sub-head name. May throw — dialog stays open. */
  onCreate: (name: string) => Promise<void>;
}

/**
 * Adding a row in a taxonomy block = adding a custom SUB-HEAD under that
 * block's head. The sub-head is registered in the project's custom taxonomy
 * first, so it immediately appears in Vendor Registration / PR dropdowns too.
 */
export function AddSubheadRowDialog({ open, onClose, head, onCreate }: Props) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setName(""); setBusy(false); } }, [open]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      await onCreate(trimmed);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add sub-head row</DialogTitle>
          <DialogDescription className="text-[12px]">
            Creates a new sub-head under <strong>{head}</strong>. It becomes
            available project-wide — Vendor Registration, PR sheets and entry
            forms will list it immediately.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label className="text-[11px]">Sub-head name</Label>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }}
            placeholder="e.g. Set Materials — Imported"
            className="h-9 text-[12px]"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={busy || !name.trim()}>
            {busy ? "Adding…" : "Add row"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
