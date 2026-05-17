import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { api, ApiError } from "@/app/lib/api";
import { CATEGORIES, DEPARTMENTS, PAYMENT_MODES } from "@/app/lib/constants";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/app/components/ui/dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import { Textarea } from "@/app/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group";
import { Checkbox } from "@/app/components/ui/checkbox";
import { toast } from "sonner";
import { Upload, X } from "lucide-react";
import type { EntryRow } from "@/app/components/shared/ExpenseSheetTable";

interface FormData {
  vendor_name: string;
  category: string;
  department: string;
  description: string;
  budget_allocated: string;
  total_bill_amount: string;
  advance_paid: string;
  amount_to_be_paid: string;
  gst_amount: string;
  tds_amount: string;
  bank_account_name: string;
  bank_account_number: string;
  ifsc_code: string;
  pan_number: string;
  gst_number: string;
  has_bill_copy: boolean;
  has_aadhar_gst_copy: boolean;
  payment_mode: string;
}

const defaultValues: FormData = {
  vendor_name: "", category: "", department: "",
  description: "", budget_allocated: "0", total_bill_amount: "", advance_paid: "0",
  amount_to_be_paid: "", gst_amount: "0", tds_amount: "0", bank_account_name: "",
  bank_account_number: "", ifsc_code: "", pan_number: "", gst_number: "",
  has_bill_copy: false, has_aadhar_gst_copy: false, payment_mode: "cash",
};

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  editEntry?: EntryRow | null;
  onSaved: () => void;
  selectedDate: string;
}

export function AddEntryDrawer({ open, onClose, projectId, editEntry, onSaved, selectedDate }: Props) {
  const { register, handleSubmit, watch, setValue, reset, formState: { errors } } = useForm<FormData>({ defaultValues, mode: "onChange" });
  const [loading, setLoading] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const totalBill = parseFloat(watch("total_bill_amount") || "0") || 0;
  const advancePaid = parseFloat(watch("advance_paid") || "0") || 0;
  const amountToBePaid = parseFloat(watch("amount_to_be_paid") || "0") || 0;
  const tdsAmount = parseFloat(watch("tds_amount") || "0") || 0;
  const balance = totalBill - advancePaid;
  const netPayable = amountToBePaid - tdsAmount;

  const fmt = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

  useEffect(() => {
    if (editEntry) {
      reset({
        vendor_name: editEntry.vendor_name,
        category: editEntry.category,
        description: editEntry.description,
        budget_allocated: "0",
        total_bill_amount: String(editEntry.amount_to_be_paid),
        advance_paid: "0",
        amount_to_be_paid: String(editEntry.amount_to_be_paid),
        gst_amount: String(editEntry.gst_amount),
        tds_amount: "0",
        bank_account_name: "",
        bank_account_number: editEntry.bank_account_number || "",
        ifsc_code: "", pan_number: "", gst_number: "",
        has_bill_copy: false, has_aadhar_gst_copy: false,
        payment_mode: editEntry.payment_mode || "cash", department: "",
      });
    } else {
      reset(defaultValues);
    }
    setUploadFile(null);
  }, [editEntry, open]);

  const onValidationError = () => toast.error("Please fill all required fields before saving");

  const save = async (data: FormData, andSubmit: boolean) => {
    if (!data.category) {
      toast.error("Please select a Category before saving");
      return;
    }
    setLoading(true);
    try {
      const payload = {
        entry_date: selectedDate, vendor_name: data.vendor_name, category: data.category,
        department: data.department || null, description: data.description,
        budget_allocated: parseFloat(data.budget_allocated) || 0,
        total_bill_amount: parseFloat(data.total_bill_amount) || 0,
        advance_paid: parseFloat(data.advance_paid) || 0,
        amount_to_be_paid: parseFloat(data.amount_to_be_paid) || 0,
        gst_amount: parseFloat(data.gst_amount) || 0,
        tds_amount: parseFloat(data.tds_amount) || 0,
        bank_account_name: data.bank_account_name, bank_account_number: data.bank_account_number,
        ifsc_code: data.ifsc_code, pan_number: data.pan_number, gst_number: data.gst_number,
        has_bill_copy: data.has_bill_copy, has_aadhar_gst_copy: data.has_aadhar_gst_copy,
        payment_mode: data.payment_mode,
      };

      let entryId: string;
      if (editEntry) {
        const updated = await api.patch<{ id: string }>(`/entries/${editEntry.id}`, payload);
        entryId = updated.id;
      } else {
        const created = await api.post<{ id: string }>(`/projects/${projectId}/entries`, payload);
        entryId = created.id;
      }

      if (uploadFile) {
        const fd = new FormData();
        fd.append("file", uploadFile);
        try { await api.upload(`/entries/${entryId}/documents`, fd); }
        catch { toast.warning("Entry saved but document upload failed"); }
      }

      if (andSubmit) {
        await api.post(`/entries/${entryId}/submit`);
        toast.success("Entry submitted for review");
      } else {
        toast.success(editEntry ? "Entry updated" : "Entry saved as draft");
      }
      onSaved();
      onClose();
    } catch (err: any) {
      toast.error(err.message || "Failed to save entry");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 py-4 border-b flex-shrink-0">
          <DialogTitle className="text-base font-semibold text-[#1A2B4A]">
            {editEntry ? "Edit Entry" : "Log New Entry"}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Basic Info */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Basic Info</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Category *</Label>
                <Select onValueChange={(v) => setValue("category", v, { shouldValidate: true })} defaultValue={editEntry?.category}>
                  <SelectTrigger className={`h-8 text-sm ${errors.category ? "border-red-500" : ""}`}><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
                {errors.category && <p className="text-xs text-red-500">Category is required</p>}
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Department</Label>
                <Select onValueChange={(v) => setValue("department", v)}>
                  <SelectTrigger className="h-8 text-sm"><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>{DEPARTMENTS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Description *</Label>
              <Textarea {...register("description", { required: "Description is required" })} rows={2}
                className={`text-sm resize-none ${errors.description ? "border-red-500 focus-visible:ring-red-500" : ""}`}
                placeholder="e.g. Advance Amount towards Line production Service at Manali" />
              {errors.description && <p className="text-xs text-red-500">{errors.description.message}</p>}
            </div>
          </div>

          {/* Party & Compliance */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Party & Compliance</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Vendor Name (Party Name) *</Label>
                <Input {...register("vendor_name", { required: true })} className="h-8 text-sm" placeholder="e.g. Prachi Enterprises" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">PAN Number</Label>
                <Input {...register("pan_number")} className="h-8 text-sm font-mono" placeholder="ABCDE1234F" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">GST Registration No.</Label>
                <Input {...register("gst_number")} className="h-8 text-sm font-mono" placeholder="27ABCDE1234F1Z5" />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Payment Mode</Label>
              <RadioGroup defaultValue="cash" onValueChange={(v) => setValue("payment_mode", v)} className="flex flex-wrap gap-3">
                {PAYMENT_MODES.map((m) => (
                  <label key={m.value} className="flex items-center gap-1.5 cursor-pointer text-sm">
                    <RadioGroupItem value={m.value} />{m.label}
                  </label>
                ))}
              </RadioGroup>
            </div>
          </div>

          {/* Financial */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Financial Details</h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Budget Allocated (Col D)", name: "budget_allocated", placeholder: "0" },
                { label: "Total Bill Received (Col E) *", name: "total_bill_amount", placeholder: "0.00", required: true },
                { label: "Advanced Paid Till Date (Col F)", name: "advance_paid", placeholder: "0" },
                { label: "Amount to be Paid Now (Col H) *", name: "amount_to_be_paid", placeholder: "0.00", required: true },
                { label: "GST Amount (Col I)", name: "gst_amount", placeholder: "0" },
                { label: "TDS Amount (Col J)", name: "tds_amount", placeholder: "0" },
              ].map(({ label, name, placeholder, required }) => (
                <div key={name} className="space-y-1">
                  <Label className="text-xs">{label}</Label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs">₹</span>
                    <Input {...register(name as any, { required })} className="h-8 text-sm font-mono pl-6" placeholder={placeholder} />
                  </div>
                </div>
              ))}
              <div className="space-y-1">
                <Label className="text-xs">Balance Amt Payable (Col G — auto)</Label>
                <div className="h-8 px-3 border rounded-md bg-gray-50 flex items-center text-sm font-mono text-gray-500">{fmt(balance)}</div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Net Payable (Col K — auto)</Label>
                <div className="h-8 px-3 border rounded-md bg-[#1A2B4A]/5 flex items-center text-sm font-mono font-semibold text-[#1A2B4A]">{fmt(netPayable)}</div>
              </div>
            </div>
          </div>

          {/* Banking */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Banking Details</h3>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Beneficiary Name (Col L)</Label>
                <Input {...register("bank_account_name")} className="h-8 text-sm" placeholder="Account holder name" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Account Number (Col M)</Label>
                <Input {...register("bank_account_number")} className="h-8 text-sm font-mono" placeholder="0000000000" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">IFSC Code (Col N)</Label>
                <Input {...register("ifsc_code")} className="h-8 text-sm font-mono" placeholder="HDFC0000123" />
              </div>
            </div>
          </div>

          {/* Documents */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Documents</h3>
            <div className="flex gap-4 mb-2">
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <Checkbox checked={watch("has_bill_copy")} onCheckedChange={(v) => setValue("has_bill_copy", !!v)} />
                Bill Copy (Col Q)
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <Checkbox checked={watch("has_aadhar_gst_copy")} onCheckedChange={(v) => setValue("has_aadhar_gst_copy", !!v)} />
                Aadhar/GST Copy (Col R)
              </label>
            </div>
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) setUploadFile(f); }}
              className={`border-2 border-dashed rounded-lg p-4 text-center transition-colors ${dragging ? "border-[#2563EB] bg-blue-50" : "border-gray-200 hover:border-gray-300"}`}
            >
              {uploadFile ? (
                <div className="flex items-center justify-between px-2">
                  <span className="text-sm text-gray-600">{uploadFile.name}</span>
                  <button onClick={() => setUploadFile(null)} className="text-gray-400 hover:text-red-500"><X size={14} /></button>
                </div>
              ) : (
                <label className="cursor-pointer">
                  <Upload size={18} className="mx-auto mb-1 text-gray-300" />
                  <p className="text-xs text-gray-400">Drag & drop or <span className="text-[#2563EB]">click to upload</span></p>
                  <p className="text-xs text-gray-300 mt-0.5">Images, PDF · max 10MB</p>
                  <input type="file" className="hidden" accept="image/*,.pdf" onChange={(e) => setUploadFile(e.target.files?.[0] || null)} />
                </label>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="px-6 py-3 border-t bg-gray-50 flex-shrink-0 gap-2">
          <Button type="button" variant="outline" onClick={onClose} className="flex-1">Cancel</Button>
          <Button type="button" variant="outline" disabled={loading}
            onClick={handleSubmit((d) => save(d, false), onValidationError)} className="flex-1">
            {loading ? "Saving…" : "Save Draft"}
          </Button>
          <Button type="button" disabled={loading}
            onClick={handleSubmit((d) => save(d, true), onValidationError)} className="flex-1 bg-[#2563EB] hover:bg-[#1D4ED8]">
            {loading ? "Submitting…" : "Save & Submit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
