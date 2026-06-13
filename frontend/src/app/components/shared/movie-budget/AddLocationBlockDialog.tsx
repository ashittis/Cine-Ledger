"use client";

import { useEffect, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
  DialogDescription,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/app/components/ui/select";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Heads available on this tab (1 for Art/Action/Songs, many for detail tabs). */
  heads: string[];
  /** Called with (locationName, head). May throw — dialog stays open. */
  onCreate: (locationName: string, head: string) => Promise<void>;
}

/**
 * Adds a location to the current tab. Single-head tabs (Art / Action / Songs)
 * get an in-tab location block under one head. Multi-head tabs (Shooting /
 * Pre-Prod / Post) get a whole new tab cloned from the full template, scoped to
 * the location — so the user only types the name.
 */
export function AddLocationBlockDialog({ open, onClose, heads, onCreate }: Props) {
  const multiHead = heads.length > 1;
  const [name, setName] = useState("");
  const [head, setHead] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setName(""); setHead(heads.length === 1 ? heads[0] : ""); setBusy(false); }
  }, [open, heads]);

  const canSubmit = !!name.trim() && (multiHead || !!head) && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    try {
      await onCreate(name.trim(), multiHead ? "" : head);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{multiHead ? "Add location tab" : "Add location block"}</DialogTitle>
          <DialogDescription className="text-[12px]">
            {multiHead
              ? "Creates a new tab with the full template of this tab, scoped to the location (e.g. \"Shooting (Mumbai)\"). Spend for entries tagged with this location lands here."
              : "Adds a fresh copy of the head's sub-head template under a new location heading. All blocks add up into the consolidated totals."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-[11px]">Location name</Label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }}
              placeholder="e.g. Mumbai"
              className="h-9 text-[12px]"
            />
          </div>
          {!multiHead && heads.length > 1 && (
            <div>
              <Label className="text-[11px]">Head of expense</Label>
              <Select value={head} onValueChange={setHead}>
                <SelectTrigger className="h-9 text-[12px]">
                  <SelectValue placeholder="Select head…" />
                </SelectTrigger>
                <SelectContent>
                  {heads.map((h) => (
                    <SelectItem key={h} value={h} className="text-[12px]">{h}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? "Adding…" : multiHead ? "Add location tab" : "Add block"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
