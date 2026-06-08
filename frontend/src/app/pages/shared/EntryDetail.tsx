"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AuditTrail } from "@/app/components/shared/AuditTrail";
import { DocumentViewer } from "@/app/components/shared/DocumentViewer";
import { formatDate, formatDateTime, formatEntryNumber } from "@/app/lib/formatters";
import { Button } from "@/app/components/ui/button";
import { ChevronLeft, FileText } from "lucide-react";

interface Entry {
  id: string;
  entry_number: number;
  entry_date: string;
  vendor_name: string;
  category: string;
  description: string;
  department: string | null;
  budget_allocated: number;
  total_bill_amount: number;
  advance_paid: number;
  balance_amt_payable: number;
  amount_to_be_paid: number;
  gst_amount: number;
  tds_amount: number;
  net_payable: number;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  gst_number: string;
  has_bill_copy: boolean;
  has_aadhar_gst_copy: boolean;
  has_agreement_copy: boolean;
  payment_mode: string;
  status: string;
  flag_note: string | null;
  created_by_name: string;
  reviewed_at: string | null;
  submitted_at: string | null;
  payment_req_no: number | null;
  payment_req_id: string | null;
  is_advance_breakdown: boolean;
  documents: { id: string; file_name: string; mime_type: string }[];
  audit_logs: { id: string; action: string; user_name: string; created_at: string }[];
}

interface PRStatusShape { id: string; pr_no: number; status: string; }

const FieldRow = ({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) => (
  <div className="flex items-start py-2 border-b border-gray-100 last:border-0">
    <span className="text-xs text-gray-400 w-44 flex-shrink-0 pt-0.5">{label}</span>
    <span className={`text-sm text-foreground font-medium flex-1 ${mono ? "font-mono tabular-nums" : ""}`}>
      {value || "—"}
    </span>
  </div>
);

export function EntryDetail() {
  const { entryId } = useParams() as { entryId: string };
  const router = useRouter();
  const { user } = useAuth();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  // v4 Phase 5: when this entry is a line item of a PR, fetch the parent PR
  // status so we can render the immutability lock banner.
  const [parentPR, setParentPR] = useState<PRStatusShape | null>(null);

  // Account's Team needs Approve / Flag / Release Payment buttons, which only
  // exist on the dedicated /accounts-team/entries/[id] page. Redirect them
  // before we even fetch — `replace` so back-navigation skips this page.
  useEffect(() => {
    if (user?.role === "accounts_team" && entryId) {
      router.replace(`/accounts-team/entries/${entryId}`);
    }
  }, [user?.role, entryId, router]);

  useEffect(() => {
    if (!entryId) return;
    api.get<Entry>(`/entries/${entryId}`)
      .then((data) => {
        setEntry(data);
        setSelectedDocId(data.documents[0]?.id ?? null);
        if (data.payment_req_id) {
          api.get<PRStatusShape>(`/payment-requisitions/${data.payment_req_id}`)
            .then(setParentPR)
            .catch(() => setParentPR(null));
        }
      })
      .catch(() => router.back())
      .finally(() => setLoading(false));
  }, [entryId]);

  // Backend serializes PRStatus by its lowercase `.value` ("paid"), not the
  // Python enum NAME ("PAID"). Match the wire value.
  const isLocked = parentPR?.status === "paid";

  const fmt = (n: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-gray-400 text-sm">Loading…</div>;
  }
  if (!entry) return null;

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div className="px-5 py-3.5 border-b bg-white flex items-center justify-between">
        <button
          onClick={() => router.back()}
          className="flex items-center gap-1.5 text-gray-500 hover:text-foreground text-sm"
        >
          <ChevronLeft size={16} /> Back
        </button>
        <div className="flex items-center gap-2">
          <StatusBadge status={entry.status as any} />
          <span className="font-mono text-xs text-gray-400">{formatEntryNumber(entry.entry_number)}</span>
        </div>
      </div>

      {/* Main content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left: Fact sheet */}
        <div className="w-1/2 border-r overflow-y-auto px-5 py-4">
          <h2 className="text-base font-semibold text-foreground mb-4">{entry.description}</h2>

          {isLocked && parentPR && (
            <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800 flex items-center gap-2">
              <FileText size={14} />
              <div>
                <strong>Locked.</strong> This entry is a line item of <span className="font-mono">PR-{String(parentPR.pr_no).padStart(3, "0")}</span>,
                which has been marked paid — its rupee figures are now immutable.
              </div>
            </div>
          )}

          {entry.is_advance_breakdown && (
            <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
              <strong>Advance breakdown.</strong> This row is a department-wise reconciliation
              of an earlier advance — it doesn&apos;t independently reduce the budget.
            </div>
          )}

          {entry.flag_note && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              <strong>Flagged:</strong> {entry.flag_note}
            </div>
          )}

          <div className="mb-5">
            <FieldRow label="Date" value={formatDate(entry.entry_date)} />
            <FieldRow label="Vendor Name" value={entry.vendor_name} />
            <FieldRow label="Head of Expenses" value={entry.category} />
            <FieldRow label="Department" value={entry.department} />
            <FieldRow label="Payment Mode" value={entry.payment_mode?.replace("_", " ").toUpperCase()} />
            <FieldRow label="Submitted By" value={entry.created_by_name} />
            {entry.submitted_at && (
              <FieldRow label="Submitted At" value={formatDateTime(entry.submitted_at)} />
            )}
            {entry.reviewed_at && (
              <FieldRow label="Reviewed At" value={formatDateTime(entry.reviewed_at)} />
            )}
          </div>

          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Financial</h3>
          <div className="bg-gray-50 rounded-lg px-4 py-1 mb-5">
            <FieldRow label="Budget (Col D)" value={fmt(entry.budget_allocated)} mono />
            <FieldRow label="Total Bill (Col E)" value={fmt(entry.total_bill_amount)} mono />
            <FieldRow label="Advance Paid (Col F)" value={fmt(entry.advance_paid)} mono />
            <FieldRow label="Balance Payable (Col G)" value={fmt(entry.balance_amt_payable)} mono />
            <FieldRow label="Amount to Pay (Col H)" value={fmt(entry.amount_to_be_paid)} mono />
            <FieldRow label="GST (Col I)" value={fmt(entry.gst_amount)} mono />
            <FieldRow label="TDS (Col J)" value={fmt(entry.tds_amount)} mono />
            <FieldRow
              label="Net Payable (Col K)"
              value={<span className="font-semibold text-base">{fmt(entry.net_payable)}</span>}
              mono
            />
          </div>

          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Banking & Compliance</h3>
          <div className="bg-gray-50 rounded-lg px-4 py-1 mb-5">
            <FieldRow label="Beneficiary (Col L)" value={entry.bank_account_name} />
            <FieldRow label="Account No. (Col M)" value={entry.bank_account_number} mono />
            <FieldRow label="IFSC (Col N)" value={entry.ifsc_code} mono />
            <FieldRow label="PAN (Col O)" value={entry.pan_number} mono />
            <FieldRow label="GST Reg. (Col P)" value={entry.gst_number} mono />
            <FieldRow label="Bill Copy (Col Q)" value={entry.has_bill_copy ? "Yes" : "No"} />
            <FieldRow label="Aadhar/GST Copy (Col R)" value={entry.has_aadhar_gst_copy ? "Yes" : "No"} />
            <FieldRow label="Agreement Copy" value={entry.has_agreement_copy ? "Yes" : "No"} />
          </div>

          <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-3">Activity</h3>
          <AuditTrail logs={entry.audit_logs} />
        </div>

        {/* Right: Document viewer */}
        <div className="w-1/2 bg-gray-50 flex flex-col">
          <div className="px-4 py-3 border-b bg-white text-xs text-gray-500 flex items-center gap-2">
            <FileText size={13} />
            {entry.documents.length > 0
              ? `${entry.documents.length} document(s) attached`
              : "No documents attached"}
          </div>
          {entry.documents.length > 1 && (
            <div className="px-4 py-2 border-b bg-white flex flex-wrap gap-1.5">
              {entry.documents.map((doc) => (
                <button
                  key={doc.id}
                  onClick={() => setSelectedDocId(doc.id)}
                  className={`h-7 px-2.5 rounded-md text-xs truncate max-w-[160px] transition-colors ${
                    doc.id === selectedDocId
                      ? "bg-foreground text-background"
                      : "text-gray-500 hover:bg-gray-100"
                  }`}
                >
                  {doc.file_name}
                </button>
              ))}
            </div>
          )}
          {selectedDocId ? (
            <div className="flex-1 min-h-0">
              <DocumentViewer docId={selectedDocId} />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center p-4 text-center text-gray-300">
              <div>
                <FileText size={40} className="mx-auto mb-2" />
                <p className="text-sm">No documents attached</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
