"use client";

import { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/app/components/ui/select";

interface SectionOption {
  id: string;
  display_name: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  existingSections: SectionOption[];
  onCreate: (payload: { display_name: string; start_from: string }) => Promise<void>;
}

export function NewTabDialog({ open, onClose, existingSections, onCreate }: Props) {
  const [name, setName] = useState("");
  const [start, setStart] = useState<"blank" | string>("blank"); // "blank" or "copy:<id>"
  const [busy, setBusy] = useState(false);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onCreate({ display_name: name.trim(), start_from: start });
      setName("");
      setStart("blank");
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New Budget Section</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="mb-newtab-name" className="text-xs">Section Name</Label>
            <Input
              id="mb-newtab-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Marketing & Distribution"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Start from</Label>
            <Select value={start} onValueChange={(v) => setStart(v)}>
              <SelectTrigger>
                <SelectValue placeholder="Select…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="blank">Blank sheet</SelectItem>
                {existingSections.map((s) => (
                  <SelectItem key={s.id} value={`copy:${s.id}`}>
                    Copy from: {s.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              Copying preserves the column layout and the structural rows (group headers, totals).
              Numeric amounts are zeroed.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={handleCreate} disabled={busy || !name.trim()}>
            {busy ? "Creating…" : "Create section"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
