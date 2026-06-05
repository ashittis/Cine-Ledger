"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { Button } from "@/app/components/ui/button";
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, RefreshCw } from "lucide-react";
import { formatDate } from "@/app/lib/formatters";
import { toast } from "sonner";

interface SheetResponse {
  sheet_url: string | null;
  sheet_exists: boolean;
}

interface Project {
  id: string;
  name: string;
  code: string;
}

function offsetDate(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function DailySheetViewer() {
  const { projectId, sheetDate } = useParams() as { projectId: string; sheetDate: string };
  const router = useRouter();
  const { user } = useAuth();
  const [sheet, setSheet] = useState<SheetResponse | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const canRegenerate = user?.role === "admin" || user?.role === "accounts_team";

  const handleDownload = async () => {
    if (!projectId || !sheetDate) return;
    setDownloading(true);
    try {
      await api.download(
        `/projects/${projectId}/sheet/${sheetDate}/download`,
        `SVC_${sheetDate}.xlsx`
      );
    } catch {
      toast.error("Download failed");
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    if (!projectId) return;
    api.get<Project>(`/projects/${projectId}`).then(setProject).catch(() => {});
  }, [projectId]);

  const loadSheet = () => {
    if (!projectId || !sheetDate) return;
    setLoading(true);
    api.get<SheetResponse>(`/projects/${projectId}/sheet/${sheetDate}`)
      .then(setSheet)
      .catch(() => setSheet({ sheet_url: null, sheet_exists: false }))
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadSheet(); }, [projectId, sheetDate]);

  const handleRegenerate = async () => {
    if (!projectId || !sheetDate) return;
    setRegenerating(true);
    try {
      await api.post(`/projects/${projectId}/sheet/${sheetDate}/regenerate`, {});
      // Wait briefly for background task, then reload
      await new Promise((r) => setTimeout(r, 1500));
      loadSheet();
    } catch {
      // silent
    } finally {
      setRegenerating(false);
    }
  };

  const goTo = (date: string) => router.push(`/projects/${projectId}/sheet/${date}`);

  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-5 py-3.5 border-b bg-white flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <FileSpreadsheet size={18} className="text-foreground" />
          <div>
            <h1 className="text-base font-semibold text-foreground">
              {project ? `${project.code} — Daily Sheet` : "Daily Sheet"}
            </h1>
            {sheetDate && (
              <p className="text-xs text-gray-400 mt-0.5">{formatDate(sheetDate)}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => sheetDate && goTo(offsetDate(sheetDate, -1))}
          >
            <ChevronLeft size={14} />
          </Button>
          <input
            type="date"
            value={sheetDate || ""}
            max={today}
            onChange={(e) => e.target.value && goTo(e.target.value)}
            className="h-8 px-2 text-xs border border-gray-200 rounded-md bg-white text-foreground"
          />
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            disabled={sheetDate === today}
            onClick={() => sheetDate && goTo(offsetDate(sheetDate, 1))}
          >
            <ChevronRight size={14} />
          </Button>

          {canRegenerate && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={handleRegenerate}
              disabled={regenerating}
            >
              <RefreshCw size={12} className={regenerating ? "animate-spin" : ""} />
              Regenerate
            </Button>
          )}

          {sheet?.sheet_exists && (
            <Button size="sm" className="h-8 gap-1.5 text-xs bg-foreground hover:bg-[#14213A]"
              onClick={handleDownload} disabled={downloading}>
              <Download size={12} /> {downloading ? "Downloading…" : "Download"}
            </Button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 bg-gray-100 flex items-center justify-center p-6">
        {loading ? (
          <div className="text-gray-400 text-sm">Loading sheet…</div>
        ) : !sheet?.sheet_exists ? (
          <div className="text-center">
            <FileSpreadsheet size={48} className="mx-auto mb-3 text-gray-200" />
            <p className="text-sm text-gray-400 mb-2">
              No sheet generated yet for {sheetDate ? formatDate(sheetDate) : "this date"}.
            </p>
            <p className="text-xs text-gray-400 mb-4">
              Sheets auto-generate when entries are added or updated.
            </p>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 text-xs"
              onClick={handleRegenerate}
              disabled={regenerating}
            >
              <RefreshCw size={12} className={regenerating ? "animate-spin" : ""} />
              Generate Now
            </Button>
          </div>
        ) : (
          <div className="bg-white rounded-xl border shadow-sm p-8 flex flex-col items-center gap-4 max-w-md w-full">
            <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center">
              <FileSpreadsheet size={32} className="text-green-600" />
            </div>
            <div className="text-center">
              <p className="font-semibold text-foreground">Sheet Ready</p>
              <p className="text-sm text-gray-400 mt-1">
                {project?.code} — {sheetDate ? formatDate(sheetDate) : ""}
              </p>
            </div>
            <p className="text-xs text-gray-400 text-center">
              Excel files cannot be previewed in the browser. Click Download to open in Excel or Google Sheets.
            </p>
            <Button className="gap-2 bg-foreground hover:bg-[#14213A] w-full"
              onClick={handleDownload} disabled={downloading}>
              <Download size={15} /> {downloading ? "Downloading…" : "Download Excel Sheet"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
