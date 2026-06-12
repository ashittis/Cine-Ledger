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
 * Adds a LOCATION BLOCK to the current tab: a fresh copy of the chosen
 * head's sub-head template under a typable location heading (e.g.
 * "Hyderabad Schedule"). Amounts across blocks roll into the consolidated
 * totals; PRs don't know location headings so SPENT stays consolidated.
 */
export function AddLocationBlockDialog({ open, onClose, heads, onCreate }: Props) {
  const [name, setName] = useState("");
  const [head, setHead] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setName(""); setHead(heads.length === 1 ? heads[0] : ""); setBusy(false); }
  }, [open, heads]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || !head || busy) return;
    setBusy(true);
    try {
      await onCreate(trimmed, head);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add location block</DialogTitle>
          <DialogDescription className="text-[12px]">
            Adds a fresh copy of the head&apos;s sub-head template under a new
            location heading. All blocks add up into the consolidated totals.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-[11px]">Location / block heading</Label>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }}
              placeholder="e.g. Hyderabad"
              className="h-9 text-[12px]"
            />
          </div>
          {heads.length > 1 && (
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
          <Button onClick={() => void submit()} disabled={busy || !name.trim() || !head}>
            {busy ? "Adding…" : "Add block"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
