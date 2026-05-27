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

export const COLOR_SWATCHES = [
  { value: "yellow", label: "Yellow", bg: "bg-yellow-100" },
  { value: "salmon", label: "Salmon", bg: "bg-orange-100" },
  { value: "green",  label: "Green",  bg: "bg-emerald-100" },
  { value: "blue",   label: "Blue",   bg: "bg-blue-50" },
  { value: "gray",   label: "Gray",   bg: "bg-gray-100" },
  { value: "none",   label: "None",   bg: "bg-transparent border border-border" },
];

export interface NewGroup {
  display_name: string;
  acct_number: string | null;
  color_class: string | null;
  after_group_id: string | null;   // null = append at end
  row_count: number;
}

interface ExistingGroup {
  id: string;
  display_name: string;
  acct_number: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  existingGroups: ExistingGroup[];
  onCreate: (group: NewGroup) => void;
}

export function AddGroupDialog({ open, onClose, existingGroups, onCreate }: Props) {
  const [name, setName] = useState("");
  const [acct, setAcct] = useState("");
  const [color, setColor] = useState("yellow");
  const [afterId, setAfterId] = useState<string>("__end__");
  const [count, setCount] = useState(5);

  const handle = () => {
    if (!name.trim()) return;
    onCreate({
      display_name: name.trim(),
      acct_number: acct.trim() || null,
      color_class: color === "none" ? null : color,
      after_group_id: afterId === "__end__" ? null : afterId,
      row_count: Math.max(0, Math.min(20, Number(count) || 0)),
    });
    setName(""); setAcct(""); setColor("yellow"); setAfterId("__end__"); setCount(5);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Group</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Group Name</Label>
            <Input
              autoFocus value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Marketing"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">ACCT# (optional)</Label>
              <Input
                value={acct}
                onChange={(e) => setAcct(e.target.value)}
                placeholder="e.g. 4000"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Initial blank rows</Label>
              <Input
                type="number" min={0} max={20}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Header colour</Label>
            <div className="flex gap-1.5">
              {COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.value}
                  type="button"
                  onClick={() => setColor(sw.value)}
                  className={`h-7 w-7 rounded ${sw.bg} ${color === sw.value ? "ring-2 ring-primary" : "ring-1 ring-border"}`}
                  title={sw.label}
                />
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Position</Label>
            <Select value={afterId} onValueChange={setAfterId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__end__">At the end</SelectItem>
                {existingGroups.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    After: {g.acct_number ? `${g.acct_number} — ` : ""}{g.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handle} disabled={!name.trim()}>Add group</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
