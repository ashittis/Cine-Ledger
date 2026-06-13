"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "@/app/lib/api";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { toast } from "sonner";
import { formatINR } from "@/app/lib/formatters";

export interface ReleasableLine {
  id: string;
  vendor_name: string;
  amount_to_be_paid: string | number;
  released_amount: string | number;
  release_pending: string | number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  prId: string;
  prNo: number;
  lines: ReleasableLine[];
  onReleased: () => void;
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The Accounts Team releases base amounts against a PR's vendor lines, in full
 * or in installments. Each line is prefilled with its pending balance; zero it
 * out to skip a line this round. Releasing the last of every line marks the PR
 * PAID; otherwise it becomes PARTIALLY_PAID and stays in the inbox.
 */
export function PRReleaseDialog({ open, onClose, prId, prNo, lines, onReleased }: Props) {
  const [loading, setLoading] = useState(false);
  const [paidDate, setPaidDate] = useState(today());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  // entry_id → amount string being released this round.
  const [amounts, setAmounts] = useState<Record<string, string>>({});

  const pendingLines = useMemo(
    () => lines.filter((l) => Number(l.release_pending) > 0),
    [lines],
  );

  useEffect(() => {
    if (open) {
      setPaidDate(today());
      setReference("");
      setNote("");
      // Default each line to its full pending balance ("release all").
      const init: Record<string, string> = {};
      for (const l of pendingLines) init[l.id] = String(Number(l.release_pending));
      setAmounts(init);
    }
  }, [open, pendingLines]);

  const totalReleasing = useMemo(
    () => pendingLines.reduce((sum, l) => sum + (Number(amounts[l.id]) || 0), 0),
    [pendingLines, amounts],
  );

  const overpaid = pendingLines.some(
    (l) => (Number(amounts[l.id]) || 0) > Number(l.release_pending) + 0.005,
  );

  const submit = async () => {
    const payloadLines = pendingLines
      .map((l) => ({ entry_id: l.id, amount: Number(amounts[l.id]) || 0 }))
      .filter((x) => x.amount > 0);
    if (payloadLines.length === 0) {
      toast.error("Enter an amount to release on at least one line");
      return;
    }
    setLoading(true);
    try {
      await api.post(`/payment-requisitions/${prId}/release`, {
        lines: payloadLines,
        paid_date: paidDate || null,
        reference_no: reference || null,
        note: note || null,
      });
      const full = payloadLines.every(
        (x, i) => Math.abs(x.amount - Number(pendingLines[i]?.release_pending)) < 0.005,
      );
      toast.success(`PR-${prNo} ${full ? "fully released" : "partially released"}`);
      onReleased();
    } catch (err) {
      const e = err as { message?: string };
      toast.error(e?.message || "Could not release payment");
    } finally {
      setLoading(false);
    }
  };

  const setAll = (mode: "full" | "zero") => {
    const next: Record<string, string> = {};
    for (const l of pendingLines) next[l.id] = mode === "full" ? String(Number(l.release_pending)) : "";
    setAmounts(next);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Release payment — PR-{prNo}</DialogTitle>
          <DialogDescription className="text-[12px]">
            Release the full pending amount or part of it per vendor. Amounts are
            base (excluding GST/TDS). Releasing every line in full closes the PR.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setAll("full")}>
              Release all pending
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setAll("zero")}>
              Clear
            </Button>
          </div>
          <span className="text-[12px] text-muted-foreground">
            Releasing now: <strong className="text-foreground tabular-nums">{formatINR(totalReleasing)}</strong>
          </span>
        </div>

        <div className="border border-border rounded-md overflow-hidden">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="bg-secondary/40 text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-1.5">Vendor</th>
                <th className="px-3 py-1.5 text-right">Base</th>
                <th className="px-3 py-1.5 text-right">Released</th>
                <th className="px-3 py-1.5 text-right">Pending</th>
                <th className="px-3 py-1.5 text-right w-40">Release now</th>
              </tr>
            </thead>
            <tbody>
              {pendingLines.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">
                  Nothing left to release on this PR.
                </td></tr>
              ) : pendingLines.map((l) => {
                const pending = Number(l.release_pending);
                const val = Number(amounts[l.id]) || 0;
                const over = val > pending + 0.005;
                return (
                  <tr key={l.id} className="border-t border-border/60">
                    <td className="px-3 py-1.5 font-medium">{l.vendor_name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(l.amount_to_be_paid)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{formatINR(l.released_amount)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{formatINR(pending)}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Input
                        type="number" step="0.01" min="0"
                        className={`h-8 text-[12px] text-right ${over ? "border-destructive" : ""}`}
                        value={amounts[l.id] ?? ""}
                        onChange={(e) => setAmounts((a) => ({ ...a, [l.id]: e.target.value }))}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="text-[11px]">Payment date</Label>
            <Input type="date" className="h-9 text-[12px]" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
          </div>
          <div>
            <Label className="text-[11px]">Reference no (optional)</Label>
            <Input className="h-9 text-[12px]" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no" />
          </div>
        </div>
        <div>
          <Label className="text-[11px]">Note (optional)</Label>
          <Textarea className="text-[12px] min-h-16" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Transfer details…" />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={loading || overpaid || totalReleasing <= 0}>
            {loading ? "Releasing…" : `Release ${formatINR(totalReleasing)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
