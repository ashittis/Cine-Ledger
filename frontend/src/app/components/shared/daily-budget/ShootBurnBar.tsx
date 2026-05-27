"use client";

import { formatINRZero as fmtINR } from "@/app/lib/formatters";

interface Props {
  projectAllocated: number;
  projectActual: number;
  projectRemaining: number;
  burnPct: number;
  daysCompleted: number;
  daysTotal: number;
  callSheetsUsed: number;
  callSheetsTotal: number;
}

export function ShootBurnBar({
  projectAllocated, projectActual, projectRemaining, burnPct,
  daysCompleted, daysTotal, callSheetsUsed, callSheetsTotal,
}: Props) {
  // Colour band: green 0–70 · amber 70–90 · red 90+.
  const band =
    burnPct >= 90 ? "bg-red-500" :
    burnPct >= 70 ? "bg-amber-500" :
                     "bg-emerald-500";
  const labelBand =
    burnPct >= 90 ? "text-red-700" :
    burnPct >= 70 ? "text-amber-700" :
                     "text-emerald-700";
  const widthPct = Math.min(100, Math.max(0, burnPct));

  return (
    <section className="bg-card border border-border rounded-lg p-4 mb-3">
      <div className="flex items-baseline justify-between gap-3 mb-3">
        <h2 className="text-[12px] font-semibold uppercase tracking-[0.06em] text-foreground">
          Shoot Schedule — Live Burn
        </h2>
        <span className={`text-[11px] font-mono tabular-nums font-semibold ${labelBand}`}>
          {burnPct.toFixed(1)}% burned
        </span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-3">
        <Stat label="Total Allocated" value={fmtINR(projectAllocated)} />
        <Stat label="Total Spent" value={fmtINR(projectActual)} />
        <Stat
          label="Remaining"
          value={fmtINR(projectRemaining)}
          tone={projectRemaining < 0 ? "negative" : undefined}
        />
        <Stat label="Days Completed" value={`${daysCompleted} / ${daysTotal}`} />
        <Stat
          label="Call Sheets"
          value={`${Number(callSheetsUsed).toFixed(callSheetsUsed % 1 ? 1 : 0)} / ${
            Number(callSheetsTotal).toFixed(callSheetsTotal % 1 ? 1 : 0)
          }`}
        />
      </div>

      <div className="h-2 rounded-full bg-secondary/60 overflow-hidden">
        <div
          className={`h-full ${band} transition-all duration-300`}
          style={{ width: `${widthPct}%` }}
        />
      </div>
    </section>
  );
}

function Stat({ label, value, tone }: {
  label: string;
  value: string;
  tone?: "negative";
}) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-0.5 text-[14px] font-mono tabular-nums font-semibold truncate ${
        tone === "negative" ? "text-red-600" : "text-foreground"
      }`}>
        {value}
      </p>
    </div>
  );
}
