"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { formatDate, formatEntryNumber, formatINR, formatPrNumber } from "@/app/lib/formatters";
import {
  ChevronDown, ChevronRight, Pencil, Trash2, FileSpreadsheet, MoreHorizontal,
} from "lucide-react";
import { TooltipProvider } from "@/app/components/ui/tooltip";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from "@/app/components/ui/dropdown-menu";
import { cn } from "@/app/components/ui/utils";
import { SheetViewport } from "@/app/components/shared/sheet/SheetViewport";
import { useResizableColumns } from "@/app/components/shared/sheet/useResizableColumns";
import { useResizableRows } from "@/app/components/shared/sheet/useResizableRows";
import { Dialog, DialogContent, DialogTitle } from "@/app/components/ui/dialog";
import { DocumentViewer } from "@/app/components/shared/DocumentViewer";

const EXPENSE_COL_IDS = [
  "entry_number", "date", "description", "category", "vendor",
  "account", "amount", "gst", "net", "mode",
];
const EXPENSE_COL_DEFAULTS: Record<string, number> = {
  entry_number: 56, date: 96, description: 240, category: 144,
  vendor: 160, account: 128, amount: 112, gst: 96, net: 112, mode: 128,
};

export interface DocRef {
  id: string;
  doc_type: string;
  file_name: string;
}

export interface EntryRow {
  id: string;
  entry_number: number;
  entry_date: string;
  vendor_name: string;
  category: string;
  description: string;
  amount_to_be_paid: number;
  gst_amount: number;
  net_payable: number;
  payment_mode: string;
  status: string;
  flag_note?: string | null;
  created_by_id: string;
  bank_account_number?: string;
  payment_batch_id?: string | null;
  /** Payment Requisition number — set when the cashier hits "Save all" and
   * this entry is bundled into a PR. Null for unstamped drafts. */
  payment_req_no?: number | null;
  /** Uploaded documents — used to render the doc columns in search results. */
  documents?: DocRef[];
  has_bill_copy?: boolean;
  has_aadhar_gst_copy?: boolean;
  has_agreement_copy?: boolean;
}

interface Props {
  entries: EntryRow[];
  canEdit?: boolean;
  currentUserId?: string;
  onEdit?: (entry: EntryRow) => void;
  onDelete?: (entry: EntryRow) => void;
  onRowClick?: (entry: EntryRow) => void;
  renderActions?: (entry: EntryRow) => React.ReactNode;
  stickyLeft?: string;
  selectable?: boolean;
  selectableStatuses?: string[];
  selectedIds?: Set<string>;
  onToggleId?: (id: string) => void;
  onToggleVisible?: (ids: string[], checked: boolean) => void;
  /** When false, render rows in a single flat tbody without date-group headers
   * and skip the fixed totals bar. Used by the global search results dialog. */
  groupByDate?: boolean;
  /** When true, hide the fixed-position totals bar (defaults to !groupByDate). */
  hideTotals?: boolean;
  /** When true, append Bill / Agreement / Aadhar-GST copy columns with
   * clickable in-app view links. Opt-in (used by the global search results). */
  showDocColumns?: boolean;
}

/** Document columns appended when `showDocColumns` is set. */
const DOC_COLS: { docType: string; label: string }[] = [
  { docType: "bill_copy", label: "Bill Copy" },
  { docType: "agreement_copy", label: "Agreement Copy" },
  { docType: "aadhar_gst_copy", label: "Aadhar/GST Copy" },
];

function groupByDate(entries: EntryRow[]): Record<string, EntryRow[]> {
  return entries.reduce<Record<string, EntryRow[]>>((acc, e) => {
    const d = e.entry_date.split("T")[0];
    if (!acc[d]) acc[d] = [];
    acc[d].push(e);
    return acc;
  }, {});
}

const PAYMENT_LABELS: Record<string, string> = {
  cash: "Cash",
  bank_transfer: "Bank Transfer",
  cheque: "Cheque",
  upi: "UPI",
};

export function ExpenseSheetTable({
  entries, canEdit, currentUserId, onEdit, onDelete, onRowClick, renderActions, stickyLeft,
  selectable, selectableStatuses = ["under_review"], selectedIds, onToggleId, onToggleVisible,
  groupByDate: groupByDateProp = true,
  hideTotals,
  showDocColumns = false,
}: Props) {
  const router = useRouter();
  const grouped = groupByDate(entries);
  const dates = Object.keys(grouped).sort((a, b) => b.localeCompare(a));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // Document being previewed in the in-app viewer modal (search doc columns).
  const [viewDocId, setViewDocId] = useState<string | null>(null);
  const totalsBarHidden = hideTotals ?? !groupByDateProp;

  const colResize = useResizableColumns({
    storageKey: "expense-sheet-table",
    columnIds: EXPENSE_COL_IDS,
    defaultWidths: EXPENSE_COL_DEFAULTS,
  });
  const rowResize = useResizableRows({
    storageKey: "expense-sheet-table",
    defaultHeight: 36,
  });

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
        <FileSpreadsheet size={20} strokeWidth={1.5} className="opacity-50" />
        <p className="text-[13px] font-medium mt-3 text-foreground">No entries yet</p>
        <p className="text-[11px] mt-1">Entries logged by the cashier will appear here</p>
      </div>
    );
  }

  const totalAmount = entries.reduce((s, e) => s + Number(e.amount_to_be_paid), 0);
  const totalGST = entries.reduce((s, e) => s + Number(e.gst_amount), 0);
  const totalNet = entries.reduce((s, e) => s + Number(e.net_payable), 0);

  // Iteration buckets: one entry per "date label" → rows. In flat mode we
  // produce a single bucket with no date header and no collapse handle.
  const buckets = groupByDateProp
    ? dates.map((d) => ({ key: d, label: formatDate(d), rows: grouped[d], showHeader: true }))
    : [{ key: "__flat__", label: "", rows: entries, showHeader: false }];

  return (
    <TooltipProvider>
      <SheetViewport storageKey="expense-sheet-table">
      <div className={totalsBarHidden ? "" : "pb-20"}>
        {buckets.map((bucket) => {
          const dayEntries = bucket.rows;
          const dayTotal = dayEntries.reduce((s, e) => s + Number(e.amount_to_be_paid), 0);
          const isCollapsed = bucket.showHeader ? collapsed[bucket.key] : false;

          return (
            <div key={bucket.key} className={bucket.showHeader ? "mb-4" : ""}>
              {bucket.showHeader && (
                <button
                  onClick={() => setCollapsed((c) => ({ ...c, [bucket.key]: !c[bucket.key] }))}
                  className="w-full flex items-center justify-between px-4 h-9 bg-secondary/40 hover:bg-secondary/60 border-y border-border text-left transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {isCollapsed
                      ? <ChevronRight size={13} strokeWidth={1.5} className="text-muted-foreground" />
                      : <ChevronDown size={13} strokeWidth={1.5} className="text-muted-foreground" />}
                    <span className="text-[12px] font-medium text-foreground">{bucket.label}</span>
                    <span className="text-[11px] text-muted-foreground ml-1">
                      {dayEntries.length} {dayEntries.length === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <AmountDisplay amount={dayTotal} size="sm" />
                </button>
              )}

              {!isCollapsed && (() => {
                const selIds = dayEntries
                  .filter((e) => selectable && selectableStatuses.includes(e.status))
                  .map((e) => e.id);
                const allChecked = selIds.length > 0 && selIds.every((id) => selectedIds?.has(id));
                const someChecked = !allChecked && selIds.some((id) => selectedIds?.has(id));
                return (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1100px]">
                    <colgroup>
                      {selectable && <col style={{ width: 36 }} />}
                      {colResize.Colgroup}
                      {showDocColumns && DOC_COLS.map((c) => <col key={c.docType} style={{ width: 130 }} />)}
                      {canEdit && <col style={{ width: 40 }} />}
                      {renderActions && <col style={{ width: 240 }} />}
                    </colgroup>
                    <thead className="sticky top-0 z-10 bg-card">
                      <tr className="border-b border-border">
                        {selectable && (
                          <th className="px-3 h-8 w-9 bg-card">
                            <input type="checkbox"
                              disabled={selIds.length === 0}
                              checked={allChecked}
                              ref={(el) => { if (el) el.indeterminate = someChecked; }}
                              onChange={(e) => onToggleVisible?.(selIds, e.target.checked)}
                              className="cursor-pointer"
                              onClick={(e) => e.stopPropagation()} />
                          </th>
                        )}
                        {[
                          { id: "entry_number", label: "#", align: "text-left" },
                          { id: "date", label: "Date", align: "text-left" },
                          { id: "description", label: "Description", align: "text-left" },
                          { id: "category", label: "Category", align: "text-left" },
                          { id: "vendor", label: "Vendor", align: "text-left" },
                          { id: "account", label: "Account", align: "text-left" },
                          { id: "amount", label: "Amount", align: "text-right" },
                          { id: "gst", label: "GST", align: "text-right" },
                          { id: "net", label: "Net", align: "text-right" },
                          { id: "mode", label: "Mode", align: "text-left" },
                        ].map((h) => (
                          <th
                            key={h.id}
                            className={cn(
                              "relative px-3 h-8 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-card whitespace-nowrap",
                              h.align,
                            )}
                          >
                            {h.label}
                            <span
                              {...colResize.getHandleProps(h.id)}
                              className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-emerald-600/40"
                              title="Drag to resize column"
                            />
                          </th>
                        ))}
                        {showDocColumns && DOC_COLS.map((c) => (
                          <th
                            key={c.docType}
                            className="px-3 h-8 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-card whitespace-nowrap text-left"
                          >
                            {c.label}
                          </th>
                        ))}
                        {canEdit && <th className="w-10 h-8 bg-card"></th>}
                        {renderActions && (
                          <th className="text-right px-3 h-8 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-card">
                            Actions
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {dayEntries.map((entry) => {
                        const canAct = canEdit && entry.created_by_id === currentUserId &&
                          (entry.status === "pending" || entry.status === "flagged");
                        const rProps = rowResize.getRowProps(entry.id);
                        return (
                          <tr
                            key={entry.id}
                            className={cn(
                              "group border-b border-border hover:bg-secondary/30 cursor-pointer transition-colors",
                              entry.status === "payment_released" && "border-l-2 border-l-success"
                            )}
                            onClick={() => onRowClick ? onRowClick(entry) : router.push(`/entries/${entry.id}`)}
                            style={rProps.style}
                          >
                            {selectable && (
                              <td className="px-3 py-2.5 w-9" onClick={(e) => e.stopPropagation()}>
                                {selectableStatuses.includes(entry.status) && (
                                  <input type="checkbox"
                                    checked={!!selectedIds?.has(entry.id)}
                                    onChange={() => onToggleId?.(entry.id)}
                                    className="cursor-pointer" />
                                )}
                              </td>
                            )}
                            <td className="relative px-3 py-2.5 font-mono tabular-nums text-[12px] text-muted-foreground">
                              {/* `#` column now shows the Payment Requisition
                                  number (PR-001 style). Falls back to the
                                  entry_number in legacy data where a PR
                                  hasn't been stamped yet — keeps display
                                  consistent during the transition. */}
                              {entry.payment_req_no
                                ? formatPrNumber(entry.payment_req_no)
                                : formatEntryNumber(entry.entry_number)}
                              <span
                                {...rowResize.getHandleProps(entry.id)}
                                className="absolute left-0 right-0 bottom-0 h-1 cursor-row-resize hover:bg-emerald-600/40 z-10"
                                title="Drag to resize row height"
                                onClick={(e) => e.stopPropagation()}
                              />
                            </td>
                            <td className="px-3 py-2.5 text-[12px] text-muted-foreground font-mono tabular-nums whitespace-nowrap">
                              {formatDate(entry.entry_date)}
                            </td>
                            <td className="px-3 py-2.5 text-[13px] text-foreground max-w-[240px]">
                              <p className="truncate font-medium">{entry.description}</p>
                              {entry.status === "flagged" && entry.flag_note && (
                                <p className="mt-0.5 text-[11px] text-danger truncate" title={entry.flag_note}>
                                  Flagged: {entry.flag_note}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-[12px] text-muted-foreground truncate">{entry.category}</td>
                            <td className="px-3 py-2.5 text-[13px] text-foreground truncate">{entry.vendor_name}</td>
                            <td className="px-3 py-2.5 text-[12px] text-muted-foreground font-mono tabular-nums truncate">
                              {entry.bank_account_number || "—"}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountDisplay amount={entry.amount_to_be_paid} size="sm" />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountDisplay amount={entry.gst_amount} size="sm" muted={!entry.gst_amount} />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountDisplay amount={entry.net_payable} size="sm" className="font-medium" />
                            </td>
                            <td className="px-3 py-2.5 text-[12px] text-muted-foreground">{PAYMENT_LABELS[entry.payment_mode] || entry.payment_mode}</td>
                            {showDocColumns && DOC_COLS.map((c) => {
                              const doc = entry.documents?.find((d) => d.doc_type === c.docType);
                              return (
                                <td key={c.docType} className="px-3 py-2.5 text-[12px]" onClick={(e) => e.stopPropagation()}>
                                  {doc ? (
                                    <button
                                      type="button"
                                      onClick={() => setViewDocId(doc.id)}
                                      className="text-emerald-700 hover:underline font-medium"
                                    >
                                      View
                                    </button>
                                  ) : (
                                    <span className="text-muted-foreground/50">—</span>
                                  )}
                                </td>
                              );
                            })}
                            {canEdit && (
                              <td className="px-2 py-2.5 w-10 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                                {canAct && (
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <button
                                        className="h-6 w-6 rounded hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center"
                                        aria-label="Row actions"
                                      >
                                        <MoreHorizontal size={13} strokeWidth={1.5} />
                                      </button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-32">
                                      <DropdownMenuItem
                                        onSelect={() => onEdit?.(entry)}
                                        className="text-[12px]"
                                      >
                                        <Pencil size={12} strokeWidth={1.5} />
                                        Edit
                                      </DropdownMenuItem>
                                      {entry.status === "pending" && (
                                        <DropdownMenuItem
                                          onSelect={() => onDelete?.(entry)}
                                          variant="destructive"
                                          className="text-[12px]"
                                        >
                                          <Trash2 size={12} strokeWidth={1.5} />
                                          Delete
                                        </DropdownMenuItem>
                                      )}
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                )}
                              </td>
                            )}
                            {renderActions && (
                              <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center gap-2 justify-end">
                                  {renderActions(entry)}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                );
              })()}
            </div>
          );
        })}
      </div>
      </SheetViewport>

      {/* Sticky totals bar — hidden in flat mode (search results, etc.) */}
      {!totalsBarHidden && (
        <div className={cn(
          "fixed bottom-0 right-0 bg-foreground text-background px-6 h-11 flex items-center gap-6 text-[12px] z-10 border-t border-border",
          stickyLeft ?? "left-[220px]"
        )}>
          <span className="text-background/60 font-mono tabular-nums">{entries.length} entries</span>
          <div className="flex items-center gap-1.5">
            <span className="text-background/60">GST</span>
            <span className="font-mono tabular-nums">{formatINR(totalGST)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-background/60">Amount</span>
            <span className="font-mono tabular-nums">{formatINR(totalAmount)}</span>
          </div>
          <div className="flex items-center gap-1.5 ml-auto">
            <span className="text-background/60">Net Payable</span>
            <span className="font-mono tabular-nums font-semibold text-[14px]">{formatINR(totalNet)}</span>
          </div>
        </div>
      )}

      {/* In-app document preview (search doc columns). */}
      <Dialog open={!!viewDocId} onOpenChange={(v) => !v && setViewDocId(null)}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-[820px] h-[80vh] p-0 gap-0 flex flex-col overflow-hidden">
          <DialogTitle className="sr-only">Document preview</DialogTitle>
          {viewDocId && <DocumentViewer docId={viewDocId} />}
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
}
