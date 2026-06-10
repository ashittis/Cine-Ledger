"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { formatINR, formatDate, formatPrNumber, formatEntryNumber } from "@/app/lib/formatters";
import { Dialog, DialogContent, DialogTitle } from "@/app/components/ui/dialog";
import { DocumentViewer } from "@/app/components/shared/DocumentViewer";

interface DocRef { id: string; doc_type: string; file_name: string }

export interface VendorSummary {
  budget_line_id: string;
  code: string;
  vendor_name: string;
  kind: string;
  project_name: string;
  project_code: string;
  given: number | string;
  budget: number | string;
  remaining: number | string;
}

export interface SearchEntry {
  id: string;
  code?: string | null;
  entry_number: number;
  entry_date: string;
  payment_req_no?: number | null;
  vendor_name?: string;
  particular_name?: string | null;
  head_of_expense?: string | null;
  sub_head_of_expense?: string | null;
  amount_to_be_paid: number | string;
  gst_amount: number | string;
  tds_amount: number | string;
  net_payable: number | string;
  bank_account_number?: string;
  ifsc_code?: string;
  contact_number?: string;
  email?: string;
  hsn_code?: string;
  documents?: DocRef[];
}

/** Global-search results table. Renders the exact column set requested for
 * search (PR-level financials + per-vendor compliance + the four document
 * copies), with each doc opening in the in-app viewer. */
export function SearchResultsTable({
  entries, onRowClick, vendorSummaries = [],
}: {
  entries: SearchEntry[];
  onRowClick?: (e: SearchEntry) => void;
  vendorSummaries?: VendorSummary[];
}) {
  const [viewDocId, setViewDocId] = useState<string | null>(null);

  const docCell = (e: SearchEntry, docType: string) => {
    const doc = e.documents?.find((d) => d.doc_type === docType);
    if (!doc) return <span className="text-muted-foreground/40">—</span>;
    return (
      <button
        type="button"
        onClick={(ev) => { ev.stopPropagation(); setViewDocId(doc.id); }}
        className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
      >
        <FileText size={12} /> View
      </button>
    );
  };

  const num = (v: number | string | undefined) => formatINR(Number(v ?? 0));

  return (
    <div className="flex-1 min-h-0 overflow-auto">
      <table className="w-full text-[12px] border-collapse whitespace-nowrap">
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b border-border text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
            <th className="px-3 py-2 text-left">PR No.</th>
            <th className="px-3 py-2 text-left">Date</th>
            <th className="px-3 py-2 text-left">Vendor Name</th>
            <th className="px-3 py-2 text-left">Head of Expense</th>
            <th className="px-3 py-2 text-left">Sub Head</th>
            <th className="px-3 py-2 text-right">Amount</th>
            <th className="px-3 py-2 text-right">GST</th>
            <th className="px-3 py-2 text-right">TDS</th>
            <th className="px-3 py-2 text-right">Net Amount</th>
            <th className="px-3 py-2 text-left">Code</th>
            <th className="px-3 py-2 text-left">Bill Copy</th>
            <th className="px-3 py-2 text-left">Agreement Copy</th>
            <th className="px-3 py-2 text-left">Aadhar/GST Copy</th>
            <th className="px-3 py-2 text-left">Account Number</th>
            <th className="px-3 py-2 text-left">IFSC Code</th>
            <th className="px-3 py-2 text-left">Cancelled Cheque</th>
            <th className="px-3 py-2 text-left">Contact Number</th>
            <th className="px-3 py-2 text-left">Email</th>
            <th className="px-3 py-2 text-left">HSN Code</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr
              key={e.id}
              onClick={() => onRowClick?.(e)}
              className="border-b border-border/60 hover:bg-secondary/30 cursor-pointer"
            >
              <td className="px-3 py-2 font-mono tabular-nums text-muted-foreground">
                {e.payment_req_no ? formatPrNumber(e.payment_req_no) : formatEntryNumber(e.entry_number)}
              </td>
              <td className="px-3 py-2 text-muted-foreground">{formatDate(e.entry_date)}</td>
              <td className="px-3 py-2 font-medium text-foreground">{e.vendor_name || e.particular_name || "—"}</td>
              <td className="px-3 py-2">{e.head_of_expense || "—"}</td>
              <td className="px-3 py-2">{e.sub_head_of_expense || "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num(e.amount_to_be_paid)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num(e.gst_amount)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num(e.tds_amount)}</td>
              <td className="px-3 py-2 text-right tabular-nums font-semibold">{num(e.net_payable)}</td>
              <td className="px-3 py-2 font-mono text-muted-foreground">{e.code || "—"}</td>
              <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}>{docCell(e, "bill_copy")}</td>
              <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}>{docCell(e, "agreement_copy")}</td>
              <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}>{docCell(e, "aadhar_gst_copy")}</td>
              <td className="px-3 py-2 font-mono tabular-nums">{e.bank_account_number || "—"}</td>
              <td className="px-3 py-2 font-mono">{e.ifsc_code || "—"}</td>
              <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}>{docCell(e, "cancelled_cheque")}</td>
              <td className="px-3 py-2">{e.contact_number || "—"}</td>
              <td className="px-3 py-2">{e.email || "—"}</td>
              <td className="px-3 py-2">{e.hsn_code || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {vendorSummaries.length > 0 && (
        <div className="border-t-2 border-border bg-secondary/20 px-3 py-3 space-y-2">
          {vendorSummaries.map((s) => (
            <div
              key={s.budget_line_id}
              className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[12px]"
            >
              <span className="font-mono font-semibold text-foreground">
                {s.code}
              </span>
              <span className="font-medium text-foreground">{s.vendor_name}</span>
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {s.kind} · {s.project_code}
              </span>
              <span className="ml-auto flex flex-wrap items-center gap-x-6 gap-y-1 tabular-nums">
                <span className="text-muted-foreground">
                  Total Given{" "}
                  <span className="font-semibold text-foreground">{num(s.given)}</span>
                </span>
                <span className="text-muted-foreground">
                  Budget{" "}
                  <span className="font-semibold text-foreground">{num(s.budget)}</span>
                </span>
                <span className="text-muted-foreground">
                  Remaining{" "}
                  <span
                    className={
                      Number(s.remaining) < 0
                        ? "font-semibold text-destructive"
                        : "font-semibold text-emerald-700"
                    }
                  >
                    {num(s.remaining)}
                  </span>
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!viewDocId} onOpenChange={(v) => !v && setViewDocId(null)}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-[820px] h-[80vh] p-0 gap-0 flex flex-col overflow-hidden">
          <DialogTitle className="sr-only">Document preview</DialogTitle>
          {viewDocId && <DocumentViewer docId={viewDocId} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
