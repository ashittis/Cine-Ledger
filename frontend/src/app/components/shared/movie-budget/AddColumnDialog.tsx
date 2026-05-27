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

export type MBColumnType = "text" | "number" | "currency" | "select" | "formula";

export interface NewColumn {
  key: string;
  label: string;
  type: MBColumnType;
  select_options?: string[];
  formula?: string;
}

const slug = (s: string) =>
  `custom_${s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24)
    || Math.random().toString(36).slice(2, 8)}`;

interface Props {
  open: boolean;
  onClose: () => void;
  /** Existing column keys so we can avoid duplicates. */
  existingKeys: Set<string>;
  onAdd: (col: NewColumn) => void;
}

export function AddColumnDialog({ open, onClose, existingKeys, onAdd }: Props) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<MBColumnType>("text");
  const [options, setOptions] = useState("");
  const [formula, setFormula] = useState("");

  const handle = () => {
    if (!label.trim()) return;
    let key = slug(label);
    while (existingKeys.has(key)) key = `${key}_${Math.random().toString(36).slice(2, 5)}`;
    const col: NewColumn = { key, label: label.trim(), type };
    if (type === "select") {
      col.select_options = options.split(",").map((s) => s.trim()).filter(Boolean);
    }
    if (type === "formula") {
      col.formula = formula.trim();
    }
    onAdd(col);
    setLabel(""); setType("text"); setOptions(""); setFormula("");
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add Column</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Column Name</Label>
            <Input
              autoFocus value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Vendor PO #"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as MBColumnType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="text">Text</SelectItem>
                <SelectItem value="number">Number</SelectItem>
                <SelectItem value="currency">Currency (₹)</SelectItem>
                <SelectItem value="select">Select (dropdown)</SelectItem>
                <SelectItem value="formula">Formula (computed)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {type === "select" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Options (comma-separated)</Label>
              <Input
                value={options}
                onChange={(e) => setOptions(e.target.value)}
                placeholder="e.g. Pending, Approved, Paid"
              />
            </div>
          )}
          {type === "formula" && (
            <div className="space-y-1.5">
              <Label className="text-xs">Formula</Label>
              <Input
                value={formula}
                onChange={(e) => setFormula(e.target.value)}
                placeholder="e.g. rate * no_of_units * 1.18"
              />
              <p className="text-[11px] text-muted-foreground">
                Reference other column keys (rate, no_of_units, amount, custom_*).
                Supports +, −, *, /, ^, parens, SUM/AVG/IF/ROUND/ABS.
              </p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={handle} disabled={!label.trim()}>Add column</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
