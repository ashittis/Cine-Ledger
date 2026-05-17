import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { AuditTrail } from "@/app/components/shared/AuditTrail";
import { formatDate, formatDateTime, formatEntryNumber } from "@/app/lib/formatters";
import { Button } from "@/app/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from "@/app/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/app/components/ui/dialog";
import { Textarea } from "@/app/components/ui/textarea";
import { Label } from "@/app/components/ui/label";
import { toast } from "sonner";
import { ChevronLeft, CheckCircle, Flag, CreditCard, FileText, ArrowLeft, ArrowRight } from "lucide-react";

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
  payment_mode: string;
  status: string;
  flag_note: string | null;
  created_by_name: string;
  reviewed_at: string | null;
  submitted_at: string | null;
  documents: { id: string; file_name: string; mime_type: string }[];
  audit_logs: { id: string; action: string; user_name: string; created_at: string }[];
}

const FieldRow = ({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) => (
  <div className="flex items-start py-2 border-b border-gray-100 last:border-0">
    <span className="text-xs text-gray-400 w-40 flex-shrink-0 pt-0.5">{label}</span>
    <span className={`text-sm text-[#1A2B4A] font-medium flex-1 ${mono ? "font-mono tabular-nums" : ""}`}>{value || "—"}</span>
  </div>
);

export function AccountantEntryReview() {
  const { entryId } = useParams();
  const navigate = useNavigate();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [loading, setLoading] = useState(true);
  const [approveOpen, setApproveOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [flagNote, setFlagNote] = useState("");
  const [docUrl, setDocUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!entryId) return;
    setLoading(true);
    try {
      const data = await api.get<Entry>(`/entries/${entryId}`);
      setEntry(data);
      if (data.documents.length > 0) {
        setDocUrl(`/api/v1/documents/${data.documents[0].id}/download`);
      }
    } catch { navigate("/accountant/queue"); }
    finally { setLoading(false); }
  }, [entryId]);

  useEffect(() => { load(); }, [load]);

  const handleApprove = async () => {
    try {
      await api.post(`/entries/${entryId}/approve`);
      toast.success("Entry approved");
      setApproveOpen(false);
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  const handleRelease = async () => {
    try {
      await api.post(`/entries/${entryId}/release-payment`);
      toast.success("Payment released");
      setReleaseOpen(false);
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  const handleFlag = async () => {
    if (!flagNote.trim()) return;
    try {
      await api.post(`/entries/${entryId}/flag`, { note: flagNote });
      toast.success("Entry flagged");
      setFlagOpen(false);
      setFlagNote("");
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  if (loading) return <div className="flex items-center justify-center h-64 text-gray-400 text-sm">Loading…</div>;
  if (!entry) return null;

  const fmt = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div className="px-5 py-3.5 border-b bg-white flex items-center justify-between">
        <button onClick={() => navigate("/accountant/queue")} className="flex items-center gap-1.5 text-gray-500 hover:text-[#1A2B4A] text-sm">
          <ChevronLeft size={16} /> Back to Queue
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
          <h2 className="text-base font-semibold text-[#1A2B4A] mb-4">{entry.description}</h2>

          {entry.flag_note && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              <strong>Flagged:</strong> {entry.flag_note}
            </div>
          )}

          <div className="space-y-0 mb-5">
            <FieldRow label="Date" value={formatDate(entry.entry_date)} />
            <FieldRow label="Party Name" value={entry.vendor_name} />
            <FieldRow label="Head of Expenses" value={entry.category} />
            <FieldRow label="Department" value={entry.department} />
            <FieldRow label="Payment Mode" value={entry.payment_mode?.replace("_", " ").toUpperCase()} />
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
            <FieldRow label="Net Payable (Col K)" value={<span className="font-semibold text-base">{fmt(entry.net_payable)}</span>} mono />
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
          <div className="flex-1 flex items-center justify-center p-4">
            {docUrl ? (
              entry.documents[0]?.mime_type?.startsWith("image/") ? (
                <img src={docUrl} alt="Receipt" className="max-h-full max-w-full object-contain rounded-lg shadow" />
              ) : (
                <iframe src={docUrl} className="w-full h-full rounded-lg" title="Document" />
              )
            ) : (
              <div className="text-center text-gray-300">
                <FileText size={40} className="mx-auto mb-2" />
                <p className="text-sm">No document uploaded</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Action bar */}
      {["under_review", "approved"].includes(entry.status) && (
        <div className="px-5 py-3 border-t bg-white flex items-center justify-end gap-2">
          {entry.status === "under_review" && (
            <>
              <Button variant="outline" className="border-red-200 text-red-600 hover:bg-red-50 gap-1.5"
                onClick={() => { setFlagNote(""); setFlagOpen(true); }}>
                <Flag size={14} /> Flag
              </Button>
              <Button className="bg-green-600 hover:bg-green-700 gap-1.5" onClick={() => setApproveOpen(true)}>
                <CheckCircle size={14} /> Approve
              </Button>
            </>
          )}
          {entry.status === "approved" && (
            <Button className="bg-[#14532D] hover:bg-[#166534] gap-1.5" onClick={() => setReleaseOpen(true)}>
              <CreditCard size={14} /> Release Payment
            </Button>
          )}
        </div>
      )}

      {/* Approve Confirm */}
      <AlertDialog open={approveOpen} onOpenChange={setApproveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approve Entry?</AlertDialogTitle>
            <AlertDialogDescription>
              Approve <strong>{entry.description}</strong> from {entry.vendor_name} for{" "}
              <strong>{fmt(entry.net_payable)}</strong>?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleApprove} className="bg-green-600 hover:bg-green-700">Approve</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Release Payment Confirm */}
      <AlertDialog open={releaseOpen} onOpenChange={setReleaseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Release Payment?</AlertDialogTitle>
            <AlertDialogDescription>
              Release <strong>{fmt(entry.net_payable)}</strong> to <strong>{entry.bank_account_name || entry.vendor_name}</strong>?
              This action is final.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRelease} className="bg-[#14532D] hover:bg-[#166534]">Release Payment</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Flag Dialog */}
      <Dialog open={flagOpen} onOpenChange={setFlagOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Flag Entry</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Reason for flagging *</Label>
              <Textarea value={flagNote} onChange={(e) => setFlagNote(e.target.value)} rows={3}
                placeholder="e.g. GST number is missing, Invoice amount doesn't match" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFlagOpen(false)}>Cancel</Button>
            <Button className="bg-red-600 hover:bg-red-700" disabled={!flagNote.trim()} onClick={handleFlag}>Flag Entry</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
