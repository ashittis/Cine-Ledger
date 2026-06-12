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
  /** The taxonomy group the new head is created under. */
  group: string;
  /** Called with the trimmed head name. May throw — dialog stays open. */
  onCreate: (name: string) => Promise<void>;
}

/**
 * Adding a block in a taxonomy tab = adding a custom HEAD OF EXPENSE under
 * that tab's group. The head is registered in the project's custom taxonomy
 * first, so it propagates project-wide (Vendor Registration, PRs, Summary).
 */
export function AddHeadBlockDialog({ open, onClose, group, onCreate }: Props) {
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
          <DialogTitle>Add head of expense</DialogTitle>
          <DialogDescription className="text-[12px]">
            Creates a new head under group <strong>{group}</strong>. It becomes
            available project-wide — Vendor Registration, PR sheets and the
            Summary tab will include it immediately.
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label className="text-[11px]">Head of expense name</Label>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }}
            placeholder="e.g. VFX & Previsualisation"
            className="h-9 text-[12px]"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={busy || !name.trim()}>
            {busy ? "Adding…" : "Add block"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
