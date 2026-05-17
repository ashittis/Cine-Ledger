import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "@/app/lib/api";
import { todayISO } from "@/app/lib/formatters";
import { useAuth } from "@/app/context/AuthContext";
import { Button } from "@/app/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select";
import { FileSpreadsheet, Download, Eye, RefreshCw, FolderOpen, Mail } from "lucide-react";
import { toast } from "sonner";

interface Project { id: string; name: string; code: string }
interface SheetInfo {
  date: string;
  exists: boolean;
  download_url: string | null;
  entry_count: number;
}

export function AssetsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [regenerating, setRegenerating] = useState<string | null>(null);

  useEffect(() => {
    api.get<Project[]>("/projects").then((data) => {
      setProjects(data);
      if (data.length > 0) setSelectedProject(data[0].id);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedProject) return;
    setLoading(true);
    api.get<SheetInfo[]>(`/projects/${selectedProject}/sheets`)
      .then(setSheets)
      .catch(() => setSheets([]))
      .finally(() => setLoading(false));
  }, [selectedProject]);

  const handleRegenerate = async (date: string) => {
    setRegenerating(date);
    try {
      await api.post(`/projects/${selectedProject}/sheet/${date}/regenerate`);
      toast.success("Sheet regenerated");
      const updated = await api.get<SheetInfo[]>(`/projects/${selectedProject}/sheets`);
      setSheets(updated);
    } catch {
      toast.error("Failed to regenerate sheet");
    } finally {
      setRegenerating(null);
    }
  };

  const selectedProjectObj = projects.find((p) => p.id === selectedProject);

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b bg-white flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <FolderOpen size={16} className="text-[#2563EB]" />
          <h1 className="text-base font-semibold text-[#1A2B4A]">Assets</h1>
          {projects.length > 1 && (
            <Select value={selectedProject} onValueChange={setSelectedProject}>
              <SelectTrigger className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {projects.length === 1 && (
            <span className="text-sm text-gray-400">{projects[0]?.name}</span>
          )}
        </div>
        {selectedProject && (
          <Button size="sm" className="h-8 bg-[#2563EB] hover:bg-[#1D4ED8] gap-1.5 text-xs"
            onClick={() => navigate(`/projects/${selectedProject}/sheet/${todayISO()}`)}>
            <FileSpreadsheet size={13} /> Today's Sheet
          </Button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-5 bg-gray-50">
        {loading ? (
          <div className="flex items-center justify-center h-32 text-gray-400 text-sm">Loading…</div>
        ) : sheets.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3">
            <FileSpreadsheet size={32} className="text-gray-300" />
            <p className="text-sm text-gray-400">No sheets generated yet</p>
            <p className="text-xs text-gray-300">Sheets are auto-generated when entries are added</p>
            {selectedProject && (
              <Button size="sm" variant="outline" className="mt-2 gap-1.5 text-xs"
                onClick={() => handleRegenerate(todayISO())}>
                <RefreshCw size={12} /> Generate Today's Sheet
              </Button>
            )}
          </div>
        ) : (
          <div className="max-w-2xl space-y-2">
            <p className="text-xs text-gray-400 mb-4">
              {sheets.length} sheet{sheets.length !== 1 ? "s" : ""} for{" "}
              {selectedProjectObj?.name} · Auto-updated on every entry change
            </p>
            {sheets.map((sheet) => {
              const dateObj = new Date(sheet.date + "T00:00:00");
              const isToday = sheet.date === todayISO();
              return (
                <div key={sheet.date}
                  className="bg-white rounded-xl border px-4 py-3 flex items-center justify-between hover:border-[#2563EB] transition-colors">
                  <div className="flex items-center gap-3">
                    <FileSpreadsheet size={18} className={isToday ? "text-[#2563EB]" : "text-gray-400"} />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-[#1A2B4A]">
                          {dateObj.toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}
                        </span>
                        {isToday && (
                          <span className="text-xs bg-[#2563EB]/10 text-[#2563EB] px-1.5 py-0.5 rounded font-medium">Today</span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400">{sheet.entry_count} entries</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="ghost" className="h-7 text-xs gap-1 text-gray-500"
                      disabled={regenerating === sheet.date}
                      onClick={() => handleRegenerate(sheet.date)}>
                      <RefreshCw size={11} className={regenerating === sheet.date ? "animate-spin" : ""} />
                      {regenerating === sheet.date ? "…" : "Refresh"}
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5"
                      onClick={() => navigate(`/projects/${selectedProject}/sheet/${sheet.date}`)}>
                      <Eye size={11} /> View
                    </Button>
                    {sheet.exists && (
                      <Button size="sm" className="h-7 bg-[#2563EB] hover:bg-[#1D4ED8] text-xs gap-1.5"
                        onClick={async () => {
                          try {
                            await api.download(
                              `/projects/${selectedProject}/sheet/${sheet.date}/download`,
                              `SVC_${sheet.date}.xlsx`
                            );
                          } catch { toast.error("Download failed"); }
                        }}>
                        <Download size={11} /> Download
                      </Button>
                    )}
                    {user?.role === "admin" && sheet.exists && (
                      <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5"
                        onClick={async () => {
                          try {
                            await api.post(`/projects/${selectedProject}/sheet/${sheet.date}/send-email`);
                            toast.success("Email queued — will be sent to all project members");
                          } catch { toast.error("Failed to send email"); }
                        }}>
                        <Mail size={11} /> Send Email
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
