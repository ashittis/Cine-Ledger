import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { StatusBadge } from "@/app/components/shared/StatusBadge";
import { AmountDisplay } from "@/app/components/shared/AmountDisplay";
import { formatDate, formatEntryNumber } from "@/app/lib/formatters";
import { Button } from "@/app/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/app/components/ui/dialog";
import { Textarea } from "@/app/components/ui/textarea";
import { Label } from "@/app/components/ui/label";
import { toast } from "sonner";
import { CheckCircle, Flag, Clock, AlertCircle } from "lucide-react";

interface Entry {
  id: string;
  entry_number: number;
  entry_date: string;
  vendor_name: string;
  category: string;
  description: string;
  amount_to_be_paid: number;
  net_payable: number;
  status: string;
  created_by_name: string;
}
interface Project { id: string; name: string; code: string }
interface EntryListResponse { entries: Entry[]; total: number; total_net_payable: number }

export function AccountantQueue() {
  const navigate = useNavigate();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectFilter, setProjectFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [flagEntry, setFlagEntry] = useState<Entry | null>(null);
  const [flagNote, setFlagNote] = useState("");
  const [totalPending, setTotalPending] = useState(0);
  const underReviewCount = entries.filter((e) => e.status === "under_review").length;
  const flaggedCount = entries.filter((e) => e.status === "flagged").length;

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ limit: "100" });
    params.append("status", "under_review");
    params.append("status", "flagged");
    if (projectFilter !== "all") params.set("project_id", projectFilter);
    api.get<EntryListResponse>(`/entries?${params}`)
      .then((d) => {
        setEntries(d.entries);
        setTotalPending(d.total_net_payable);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [projectFilter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.get<Project[]>("/projects").then(setProjects).catch(() => {});
  }, []);

  const handleApprove = async (entry: Entry) => {
    try {
      await api.post(`/entries/${entry.id}/approve`);
      toast.success("Entry approved");
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  const handleFlag = async () => {
    if (!flagEntry || !flagNote.trim()) return;
    try {
      await api.post(`/entries/${flagEntry.id}/flag`, { note: flagNote });
      toast.success("Entry flagged");
      setFlagEntry(null);
      setFlagNote("");
      load();
    } catch (err: any) { toast.error(err.message); }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-xl font-semibold text-[#1A2B4A]">Review Queue</h1>
          <p className="text-sm text-gray-500 mt-0.5">Entries pending verification across all projects</p>
        </div>
        <div className="flex gap-2">
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="h-8 px-3 text-sm border border-gray-200 rounded-md bg-white text-[#1A2B4A]"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
          </select>
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        {[
          { label: "Under Review", count: underReviewCount, icon: Clock, color: "text-blue-600 bg-blue-50" },
          { label: "Flagged", count: flaggedCount, icon: AlertCircle, color: "text-red-600 bg-red-50" },
          { label: "Total Pending Amount", count: new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(totalPending), icon: CheckCircle, color: "text-[#1A2B4A] bg-gray-50" },
        ].map((s) => (
          <div key={s.label} className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${s.color}`}>
            <s.icon size={18} />
            <div>
              <p className="text-xs text-gray-500">{s.label}</p>
              <p className="font-semibold text-sm font-mono">{s.count}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-gray-50">
              <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">#</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">DATE</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">DESCRIPTION</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">VENDOR</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">CATEGORY</th>
              <th className="text-right px-4 py-3 text-gray-400 font-medium text-xs">NET PAYABLE</th>
              <th className="text-left px-4 py-3 text-gray-400 font-medium text-xs">STATUS</th>
              <th className="text-right px-4 py-3 text-gray-400 font-medium text-xs">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading && (
              <tr><td colSpan={8} className="text-center py-8 text-gray-400 text-sm">Loading…</td></tr>
            )}
            {!loading && entries.length === 0 && (
              <tr><td colSpan={8} className="text-center py-12 text-gray-400">
                <CheckCircle size={24} className="mx-auto mb-2 opacity-40" />
                <p className="text-sm">All caught up! No entries pending review.</p>
              </td></tr>
            )}
            {entries.map((entry) => (
              <tr key={entry.id} className="hover:bg-gray-50/50 cursor-pointer" onClick={() => navigate(`/accountant/entries/${entry.id}`)}>
                <td className="px-4 py-3 font-mono text-gray-400 text-xs">{formatEntryNumber(entry.entry_number)}</td>
                <td className="px-4 py-3 text-gray-500 text-xs">{formatDate(entry.entry_date)}</td>
                <td className="px-4 py-3 max-w-[200px]">
                  <p className="truncate font-medium text-[#1A2B4A]">{entry.description}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{entry.created_by_name}</p>
                </td>
                <td className="px-4 py-3 text-gray-600 truncate max-w-[120px]">{entry.vendor_name}</td>
                <td className="px-4 py-3 text-gray-500 text-xs">{entry.category}</td>
                <td className="px-4 py-3 text-right">
                  <AmountDisplay amount={entry.net_payable} className="text-sm font-semibold" />
                </td>
                <td className="px-4 py-3"><StatusBadge status={entry.status as any} /></td>
                <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center gap-1 justify-end">
                    <Button
                      size="sm" variant="outline"
                      className="h-6 px-2 text-xs text-red-600 border-red-200 hover:bg-red-50"
                      onClick={() => { setFlagEntry(entry); setFlagNote(""); }}
                    >
                      <Flag size={10} className="mr-1" /> Flag
                    </Button>
                    <Button
                      size="sm"
                      className="h-6 px-2 text-xs bg-green-600 hover:bg-green-700"
                      onClick={() => handleApprove(entry)}
                    >
                      <CheckCircle size={10} className="mr-1" /> Approve
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Flag Dialog */}
      <Dialog open={!!flagEntry} onOpenChange={() => { setFlagEntry(null); setFlagNote(""); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Flag Entry</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-gray-600">
              Flagging: <strong>{flagEntry?.description}</strong>
            </p>
            <div className="space-y-1.5">
              <Label>Reason for flagging *</Label>
              <Textarea
                value={flagNote}
                onChange={(e) => setFlagNote(e.target.value)}
                placeholder="e.g. GST number is missing, Invoice does not match the amount"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFlagEntry(null)}>Cancel</Button>
            <Button className="bg-red-600 hover:bg-red-700" disabled={!flagNote.trim()} onClick={handleFlag}>
              Flag Entry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
