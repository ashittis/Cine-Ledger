import { useState } from "react";
import { useNavigate } from "react-router";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { formatDate, formatEntryNumber } from "@/app/lib/formatters";
import { ChevronDown, ChevronRight, Pencil, Trash2, FileSpreadsheet } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/app/components/ui/tooltip";
import { cn } from "@/app/components/ui/utils";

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
}

interface Props {
  entries: EntryRow[];
  canEdit?: boolean;
  currentUserId?: string;
  onEdit?: (entry: EntryRow) => void;
  onDelete?: (entry: EntryRow) => void;
  onRowClick?: (entry: EntryRow) => void;
  stickyLeft?: string;
}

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

export function ExpenseSheetTable({ entries, canEdit, currentUserId, onEdit, onDelete, onRowClick, stickyLeft }: Props) {
  const navigate = useNavigate();
  const grouped = groupByDate(entries);
  const dates = Object.keys(grouped).sort((a, b) => b.localeCompare(a));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  if (entries.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-gray-400">
        <FileSpreadsheet size={32} className="mb-3 opacity-40" />
        <p className="text-sm font-medium">No entries yet</p>
        <p className="text-xs mt-1">Entries logged by the cashier will appear here</p>
      </div>
    );
  }

  const totalAmount = entries.reduce((s, e) => s + Number(e.amount_to_be_paid), 0);
  const totalGST = entries.reduce((s, e) => s + Number(e.gst_amount), 0);
  const totalNet = entries.reduce((s, e) => s + Number(e.net_payable), 0);

  return (
    <TooltipProvider>
      <div className="pb-20">
        {dates.map((date) => {
          const dayEntries = grouped[date];
          const dayTotal = dayEntries.reduce((s, e) => s + Number(e.amount_to_be_paid), 0);
          const isCollapsed = collapsed[date];

          return (
            <div key={date} className="mb-4">
              {/* Date header */}
              <button
                onClick={() => setCollapsed((c) => ({ ...c, [date]: !c[date] }))}
                className="w-full flex items-center justify-between px-4 py-2.5 bg-gray-100/80 hover:bg-gray-100 border-y border-gray-200 text-left transition-colors"
              >
                <div className="flex items-center gap-2">
                  {isCollapsed ? <ChevronRight size={14} className="text-gray-400" /> : <ChevronDown size={14} className="text-gray-400" />}
                  <span className="text-sm font-semibold text-[#1A2B4A]">{formatDate(date)}</span>
                  <span className="text-xs text-gray-400">{dayEntries.length} {dayEntries.length === 1 ? "entry" : "entries"}</span>
                </div>
                <AmountDisplay amount={dayTotal} className="text-sm font-semibold" />
              </button>

              {!isCollapsed && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs min-w-[900px]">
                    <thead>
                      <tr className="border-b bg-white">
                        <th className="text-left px-3 py-2 text-gray-400 font-medium w-12">#</th>
                        <th className="text-left px-3 py-2 text-gray-400 font-medium">Description</th>
                        <th className="text-left px-3 py-2 text-gray-400 font-medium w-32">Category</th>
                        <th className="text-left px-3 py-2 text-gray-400 font-medium w-36">Vendor</th>
                        <th className="text-left px-3 py-2 text-gray-400 font-medium w-28">Account No.</th>
                        <th className="text-right px-3 py-2 text-gray-400 font-medium w-28">Amount</th>
                        <th className="text-right px-3 py-2 text-gray-400 font-medium w-24">GST</th>
                        <th className="text-right px-3 py-2 text-gray-400 font-medium w-28">Net Payable</th>
                        <th className="text-left px-3 py-2 text-gray-400 font-medium w-28">Mode</th>
                        <th className="text-left px-3 py-2 text-gray-400 font-medium w-32">Status</th>
                        {canEdit && <th className="w-16"></th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {dayEntries.map((entry) => {
                        const canAct = canEdit && entry.created_by_id === currentUserId &&
                          (entry.status === "pending" || entry.status === "flagged");
                        return (
                          <tr
                            key={entry.id}
                            className={cn(
                              "hover:bg-blue-50/30 cursor-pointer transition-colors",
                              entry.status === "payment_released" && "border-l-2 border-l-green-600"
                            )}
                            onClick={() => onRowClick ? onRowClick(entry) : navigate(`/entries/${entry.id}`)}
                          >
                            <td className="px-3 py-2.5 font-mono text-gray-400">{formatEntryNumber(entry.entry_number)}</td>
                            <td className="px-3 py-2.5 text-[#1A2B4A] max-w-[200px]">
                              <p className="truncate font-medium">{entry.description}</p>
                            </td>
                            <td className="px-3 py-2.5 text-gray-500 truncate">{entry.category}</td>
                            <td className="px-3 py-2.5 text-gray-600 truncate">{entry.vendor_name}</td>
                            <td className="px-3 py-2.5 text-gray-400 font-mono truncate">{entry.bank_account_number || "—"}</td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountDisplay amount={entry.amount_to_be_paid} className="text-xs" />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountDisplay amount={entry.gst_amount} className="text-xs" muted={!entry.gst_amount} />
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <AmountDisplay amount={entry.net_payable} className="text-xs font-semibold" />
                            </td>
                            <td className="px-3 py-2.5 text-gray-500">{PAYMENT_LABELS[entry.payment_mode] || entry.payment_mode}</td>
                            <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                              {entry.status === "flagged" && entry.flag_note ? (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span><StatusBadge status={entry.status as any} /></span>
                                  </TooltipTrigger>
                                  <TooltipContent className="max-w-48 text-xs">{entry.flag_note}</TooltipContent>
                                </Tooltip>
                              ) : (
                                <StatusBadge status={entry.status as any} />
                              )}
                            </td>
                            {canEdit && (
                              <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                                {canAct && (
                                  <div className="flex items-center gap-1 justify-end">
                                    <button
                                      onClick={() => onEdit?.(entry)}
                                      className="p-1 rounded hover:bg-blue-100 text-gray-400 hover:text-blue-600"
                                    >
                                      <Pencil size={12} />
                                    </button>
                                    {entry.status === "pending" && (
                                      <button
                                        onClick={() => onDelete?.(entry)}
                                        className="p-1 rounded hover:bg-red-100 text-gray-400 hover:text-red-600"
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Sticky totals bar */}
      <div className={`fixed bottom-0 ${stickyLeft ?? "left-56"} right-0 bg-[#1A2B4A] text-white px-6 py-2.5 flex items-center gap-8 text-xs z-10`}>
        <span className="text-white/50">{entries.length} entries</span>
        <div className="flex items-center gap-1.5">
          <span className="text-white/50">GST:</span>
          <span className="font-mono tabular-nums">{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(totalGST)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-white/50">Amount:</span>
          <span className="font-mono tabular-nums">{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(totalAmount)}</span>
        </div>
        <div className="flex items-center gap-1.5 ml-auto">
          <span className="text-white/50">Net Payable:</span>
          <span className="font-mono tabular-nums font-semibold text-sm">{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(totalNet)}</span>
        </div>
      </div>
    </TooltipProvider>
  );
}
