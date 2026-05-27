"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  RadioGroup, RadioGroupItem,
} from "@/app/components/ui/radio-group";
import { Switch } from "@/app/components/ui/switch";
import { toast } from "sonner";
import { api } from "@/app/lib/api";
import {
  formatINRZero as fmtINR,
  formatINRShort as fmtINRShort,
} from "@/app/lib/formatters";
import type { ShootDay } from "./ShootScheduleGrid";

type Method = "equal" | "by_cs" | "by_type";


interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  scheduleId: string;
  days: ShootDay[];
  /** Pre-fill total from Movie Budget Workbook Shooting section if available. */
  prefilledTotal?: number | null;
  onAllocated: () => Promise<void>;
}

export function BudgetAllocationWizard({
  open, onClose, projectId, scheduleId, days, prefilledTotal, onAllocated,
}: Props) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [total, setTotal] = useState<string>("");
  const [method, setMethod] = useState<Method>("equal");
  const [overwrite, setOverwrite] = useState(true);
  const [perType, setPerType] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && prefilledTotal && !total) setTotal(String(prefilledTotal));
  }, [open, prefilledTotal, total]);

  useEffect(() => {
    if (!open) { setStep(1); setBusy(false); }
  }, [open]);

  const totalNum = Number(total) || 0;
  const typeBuckets = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of days) {
      counts[d.shoot_type] = (counts[d.shoot_type] || 0) + 1;
    }
    return counts;
  }, [days]);

  // Compute preview rows showing how the allocation lands per day.
  const preview = useMemo(() => {
    if (!totalNum || days.length === 0) return [];
    const eligible = days.filter((d) => d.shoot_type !== "HOLIDAY");
    if (method === "equal") {
      const per = totalNum / Math.max(1, eligible.length);
      return eligible.map((d) => ({ day: d, amount: per }));
    }
    if (method === "by_cs") {
      const totalCS = eligible.reduce((s, d) => s + Number(d.no_of_call_sheets || 0), 0);
      if (totalCS <= 0) return [];
      return eligible.map((d) => ({
        day: d, amount: totalNum * (Number(d.no_of_call_sheets || 0) / totalCS),
      }));
    }
    if (method === "by_type") {
      return eligible.map((d) => {
        const bucketTotal = Number(perType[d.shoot_type] || 0);
        const bucketSize = typeBuckets[d.shoot_type] || 1;
        return { day: d, amount: bucketTotal / bucketSize };
      });
    }
    return [];
  }, [days, method, totalNum, perType, typeBuckets]);

  const previewTotal = preview.reduce((s, p) => s + p.amount, 0);

  const handleApply = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        method,
        total_amount: totalNum,
        overwrite,
      };
      if (method === "by_type") {
        body.per_type_amounts = Object.fromEntries(
          Object.entries(perType).map(([k, v]) => [k, Number(v) || 0]),
        );
      }
      await api.post(
        `/projects/${projectId}/shoot-schedules/${scheduleId}/days/allocate`,
        body,
      );
      await onAllocated();
      toast.success("Budget allocated to schedule");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Allocation failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Budget Allocation Wizard — Step {step} of 3</DialogTitle>
          <DialogDescription>
            Distribute the total shoot budget across {days.length} day(s) in the schedule.
            Holiday days are skipped by default.
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Total Shoot Budget (₹)</Label>
              <Input
                type="number" min={0} autoFocus
                value={total}
                onChange={(e) => setTotal(e.target.value)}
                placeholder="20,00,00,000"
              />
              {prefilledTotal && (
                <p className="text-[11px] text-muted-foreground">
                  Pre-filled from Movie Budget Workbook: {fmtINR(prefilledTotal)}
                </p>
              )}
            </div>
            <div className="rounded border border-border p-3 bg-secondary/30">
              <p className="text-[12px] text-muted-foreground">
                Schedule has <strong className="text-foreground">{days.length} day(s)</strong>
                {" "}({days.filter((d) => d.shoot_type !== "HOLIDAY").length} eligible).
                Total call sheets: <strong className="text-foreground">
                  {days.reduce((s, d) => s + Number(d.no_of_call_sheets || 0), 0)}
                </strong>.
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Allocation Method</Label>
              <RadioGroup value={method} onValueChange={(v) => setMethod(v as Method)}>
                <div className="flex items-start gap-2">
                  <RadioGroupItem value="equal" id="m-equal" className="mt-1" />
                  <Label htmlFor="m-equal" className="cursor-pointer flex-1">
                    <span className="text-[13px] font-medium">Equal split</span>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {totalNum > 0 && days.length > 0
                        ? `${fmtINRShort(totalNum / Math.max(1, days.filter(d => d.shoot_type !== "HOLIDAY").length))} per day`
                        : "Divide equally across eligible days"}
                    </p>
                  </Label>
                </div>
                <div className="flex items-start gap-2">
                  <RadioGroupItem value="by_cs" id="m-cs" className="mt-1" />
                  <Label htmlFor="m-cs" className="cursor-pointer flex-1">
                    <span className="text-[13px] font-medium">Weight by Call Sheet count</span>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Days with 1.5 CS get 1.5× the base. Best for split-day schedules.
                    </p>
                  </Label>
                </div>
                <div className="flex items-start gap-2">
                  <RadioGroupItem value="by_type" id="m-type" className="mt-1" />
                  <Label htmlFor="m-type" className="cursor-pointer flex-1">
                    <span className="text-[13px] font-medium">By shoot type</span>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Set a separate budget for each shoot type (Shooting / Setwork / etc.).
                    </p>
                  </Label>
                </div>
              </RadioGroup>
            </div>

            {method === "by_type" && (
              <div className="space-y-2 border-t border-border pt-3">
                <Label className="text-xs">Amount per shoot type</Label>
                {Object.entries(typeBuckets).map(([t, count]) => (
                  <div key={t} className="flex items-center gap-2">
                    <span className="text-[12px] w-32 truncate text-muted-foreground">
                      {t.replace(/_/g, " ")} ({count} day{count !== 1 ? "s" : ""})
                    </span>
                    <Input
                      type="number" min={0}
                      placeholder="0"
                      value={perType[t] || ""}
                      onChange={(e) =>
                        setPerType((p) => ({ ...p, [t]: e.target.value }))
                      }
                      className="flex-1"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
              <Label className="text-[12px]">Overwrite existing allocations</Label>
              <Switch checked={overwrite} onCheckedChange={setOverwrite} />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3 py-2">
            <div className="rounded border border-border bg-secondary/30 px-3 py-2 grid grid-cols-3 gap-3 text-[12px]">
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Method</p>
                <p className="font-medium">{method.replace("_", " ")}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Total</p>
                <p className="font-mono tabular-nums">{fmtINR(totalNum)}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase text-muted-foreground">Will Apply To</p>
                <p className="font-medium">{preview.length} day(s)</p>
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto border border-border rounded">
              <table className="w-full text-[12px]">
                <thead className="bg-secondary/40 text-[10px] uppercase">
                  <tr>
                    <th className="text-left px-3 py-1.5">Day</th>
                    <th className="text-left px-3 py-1.5">Date</th>
                    <th className="text-left px-3 py-1.5">Type</th>
                    <th className="text-right px-3 py-1.5">CS</th>
                    <th className="text-right px-3 py-1.5">Allocation</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((p) => (
                    <tr key={p.day.id} className="border-t border-border">
                      <td className="px-3 py-1 font-mono tabular-nums">{p.day.day_number}</td>
                      <td className="px-3 py-1">{p.day.shoot_date}</td>
                      <td className="px-3 py-1 text-muted-foreground">{p.day.shoot_type}</td>
                      <td className="px-3 py-1 text-right font-mono tabular-nums">
                        {Number(p.day.no_of_call_sheets)}
                      </td>
                      <td className="px-3 py-1 text-right font-mono tabular-nums font-semibold">
                        {fmtINR(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-secondary/30 border-t-2 border-border">
                  <tr>
                    <td colSpan={4} className="px-3 py-2 font-bold uppercase text-[11px]">
                      Total preview
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">
                      {fmtINR(previewTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {Math.abs(previewTotal - totalNum) > 1 && (
              <p className="text-[11px] text-amber-700">
                ⚠ Preview total differs from the budget by{" "}
                {fmtINR(Math.abs(previewTotal - totalNum))} due to rounding /
                missing per-type amounts.
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {step > 1 && (
            <Button variant="outline" onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
              disabled={busy}>
              Back
            </Button>
          )}
          {step < 3 ? (
            <Button onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3)}
              disabled={step === 1 && totalNum <= 0}>
              Next
            </Button>
          ) : (
            <Button onClick={handleApply} disabled={busy || preview.length === 0}>
              {busy ? "Allocating…" : "Apply allocation"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
