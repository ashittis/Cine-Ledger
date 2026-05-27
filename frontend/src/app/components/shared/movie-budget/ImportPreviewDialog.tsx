"use client";

import { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs";

interface UpdatedItem {
  id: string;
  acct_number: string;
  description?: string;
  rate?: number | string;
  no_of_units?: number | string;
}
interface InsertedItem {
  acct_number: string;
  description?: string;
  rate?: number | string;
  group_id?: string | null;
}
interface SkippedItem {
  acct: string;
  reason: string;
}

export interface ImportDiff {
  updated: UpdatedItem[];
  inserted: InsertedItem[];
  skipped: SkippedItem[];
  error?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  diff: ImportDiff | null;
  onConfirm: () => Promise<void>;
}

export function ImportPreviewDialog({ open, onClose, diff, onConfirm }: Props) {
  const [busy, setBusy] = useState(false);

  if (!diff) return null;
  const hasError = !!diff.error;
  const totalChanges = diff.updated.length + diff.inserted.length;

  const handle = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import preview</DialogTitle>
          <DialogDescription>
            {hasError ? (
              <span className="text-destructive">{diff.error}</span>
            ) : (
              <>
                {diff.updated.length} row(s) will be updated ·
                {" "}{diff.inserted.length} new row(s) ·
                {" "}{diff.skipped.length} skipped.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {!hasError && (
          <Tabs defaultValue="updated" className="py-2">
            <TabsList>
              <TabsTrigger value="updated">Updated ({diff.updated.length})</TabsTrigger>
              <TabsTrigger value="inserted">New ({diff.inserted.length})</TabsTrigger>
              <TabsTrigger value="skipped">Skipped ({diff.skipped.length})</TabsTrigger>
            </TabsList>
            <TabsContent value="updated">
              <DiffList
                items={diff.updated.map((u) => ({
                  primary: u.acct_number,
                  secondary: u.description ?? "",
                  detail: numericDelta(u),
                }))}
                empty="No row updates."
              />
            </TabsContent>
            <TabsContent value="inserted">
              <DiffList
                items={diff.inserted.map((i) => ({
                  primary: i.acct_number,
                  secondary: i.description ?? "",
                  detail: i.rate !== undefined ? `rate: ${i.rate}` : "",
                }))}
                empty="No new rows."
              />
            </TabsContent>
            <TabsContent value="skipped">
              <DiffList
                items={diff.skipped.map((s) => ({
                  primary: s.acct,
                  secondary: "",
                  detail: s.reason,
                }))}
                empty="Nothing skipped."
              />
            </TabsContent>
          </Tabs>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={handle} disabled={busy || hasError || totalChanges === 0}>
            {busy ? "Applying…" : `Apply ${totalChanges} change${totalChanges === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DiffList({
  items, empty,
}: { items: { primary: string; secondary: string; detail: string }[]; empty: string }) {
  if (items.length === 0) {
    return <p className="text-[12px] text-muted-foreground py-6 text-center">{empty}</p>;
  }
  return (
    <div className="max-h-[40vh] overflow-y-auto space-y-1">
      {items.map((it, i) => (
        <div key={`${it.primary}-${i}`} className="flex items-center justify-between px-2 py-1.5 border-b border-border text-[12px]">
          <div className="min-w-0 flex-1">
            <span className="font-mono mr-3 text-muted-foreground">{it.primary}</span>
            <span className="truncate">{it.secondary}</span>
          </div>
          <span className="text-[11px] text-muted-foreground ml-2 flex-shrink-0">{it.detail}</span>
        </div>
      ))}
    </div>
  );
}

function numericDelta(u: UpdatedItem): string {
  const bits: string[] = [];
  if (u.rate !== undefined) bits.push(`rate: ${u.rate}`);
  if (u.no_of_units !== undefined) bits.push(`units: ${u.no_of_units}`);
  return bits.join(" · ");
}
