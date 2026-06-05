"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { ProjectWorkspaceHeader } from "@/app/components/shared/ProjectWorkspaceHeader";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs";
import { Button } from "@/app/components/ui/button";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/app/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  Plus, MoreVertical, Pencil, EyeOff, Trash2, Settings2, Lock, Undo2,
  Download, BookmarkPlus, Bookmark,
} from "lucide-react";
import {
  MovieBudgetSection,
  type MBRow,
  type MBSection,
  type MBColumnDef,
} from "@/app/components/shared/movie-budget/MovieBudgetSection";
import { NewTabDialog } from "@/app/components/shared/movie-budget/NewTabDialog";
import {
  ManageSectionsPanel,
  type SectionRowMeta,
} from "@/app/components/shared/movie-budget/ManageSectionsPanel";
import { SaveTemplateDialog } from "@/app/components/shared/movie-budget/SaveTemplateDialog";
import { ApplyTemplateDialog } from "@/app/components/shared/movie-budget/ApplyTemplateDialog";
import {
  ImportPreviewDialog,
  type ImportDiff,
} from "@/app/components/shared/movie-budget/ImportPreviewDialog";
import { useUndoStack } from "@/app/components/shared/movie-budget/useUndoStack";

interface WorkbookTab {
  tab_key: string;
  display_name: string;
  tab_order: number;
  sections: MBSection[];
}

interface WorkbookOut {
  project_id: string;
  tabs: WorkbookTab[];
}

// Roles allowed to edit the workbook. Aligns with backend _EDIT_ROLES in
// routers/movie_budget.py — Cashier + Producer + Admin only. Accountant and
// EP see a read-only sheet.
const EDITABLE_ROLES = new Set(["accountant", "producer", "admin"]);

export function MovieBudgetWorkbookPage() {
  const { user } = useAuth();
  const { projectId } = useParams() as { projectId: string };
  const backHref = user?.role === "accounts_team" ? "/accounts-team" : "/accountant";
  const readOnly = !user || !EDITABLE_ROLES.has(user.role);

  const [tabs, setTabs] = useState<WorkbookTab[]>([]);
  const [activeTab, setActiveTab] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [showNewTab, setShowNewTab] = useState(false);
  const [showManageSections, setShowManageSections] = useState(false);
  const [renamingTab, setRenamingTab] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingDeleteTab, setPendingDeleteTab] = useState<MBSection | null>(null);
  // Flat list of all sections — including hidden — for the Manage panel.
  const [allSections, setAllSections] = useState<SectionRowMeta[]>([]);

  // Phase 3 — template + import dialogs.
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [saveTemplateSection, setSaveTemplateSection] = useState<{ id: string; label: string } | null>(null);
  const [applyTemplateOpen, setApplyTemplateOpen] = useState(false);
  const [importDiff, setImportDiff] = useState<ImportDiff | null>(null);
  const [importingSectionId, setImportingSectionId] = useState<string | null>(null);
  // Hold the picked File across preview → commit so the user only picks once.
  const [importFile, setImportFile] = useState<File | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const undo = useUndoStack();

  // ── Workbook fetch ───────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await api.get<WorkbookOut>(`/projects/${projectId}/movie-budget`);
      setTabs(data.tabs);
      if (data.tabs.length && !data.tabs.find((t) => t.tab_key === activeTab)) {
        setActiveTab(data.tabs[0].tab_key);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load Movie Budget";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [projectId, activeTab]);

  useEffect(() => { load(); }, [load]);

  /** Fetch a fuller list that includes hidden sections — used by the
   *  ManageSectionsPanel so users can un-hide tabs they previously hid. */
  const loadAllSections = useCallback(async () => {
    if (!projectId) return;
    try {
      const data = await api.get<WorkbookOut>(
        `/projects/${projectId}/movie-budget?include_hidden=true`,
      );
      const meta: SectionRowMeta[] = data.tabs.flatMap((t) =>
        t.sections.map((s) => ({
          id: s.id, display_name: s.display_name, tab_key: s.tab_key,
          is_hidden: s.is_hidden, section_type: s.section_type,
          tab_order: s.tab_order, section_order: s.section_order,
        })),
      );
      setAllSections(meta);
    } catch {
      setAllSections([]);
    }
  }, [projectId]);

  // ── Section save (bulk-save with full payload) ────────────────────────
  const handleSectionSave = useCallback(
    async (sectionId: string, rows: MBRow[]) => {
      const payload = {
        rows: rows.map((r) => {
          const custom_fields: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(r.extras ?? {})) {
            if (k.startsWith("monthly_") || k.startsWith("custom_")) {
              custom_fields[k] = v;
            }
          }
          return {
            // Drop temp ids — server will mint a fresh UUID for those rows.
            id: r.id.startsWith("tmp_") ? null : r.id,
            row_order: r.row_order,
            row_type: r.row_type,
            group_id: r.group_id?.startsWith("tmp_") ? null : r.group_id,
            acct_number: r.acct_number,
            description: r.description,
            unit: r.unit,
            no_of_units: r.no_of_units,
            qty_per_units: r.qty_per_units,
            rate: r.rate,
            remarks: r.remarks,
            is_locked: r.is_locked,
            color_class: r.color_class,
            note: r.note,
            custom_fields,
          };
        }),
      };
      try {
        const updated = await api.post<MBSection>(
          `/projects/${projectId}/movie-budget/sections/${sectionId}/bulk-save`,
          payload,
        );
        setTabs((prev) =>
          prev.map((t) => ({
            ...t,
            sections: t.sections.map((s) => (s.id === sectionId ? updated : s)),
          })),
        );
        // Refetch the workbook so Summary tab rolls up reflect the new totals.
        await load();
        // Clear undo stack — server has the canonical state now.
        undo.clear();
        toast.success("Saved");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Save failed";
        toast.error(msg);
        throw err;
      }
    },
    [projectId, load, undo],
  );

  // ── Server-side row CRUD callbacks ────────────────────────────────────
  const handleDuplicateRow = useCallback(async (rowId: string) => {
    try {
      await api.post(`/projects/${projectId}/movie-budget/rows/${rowId}/duplicate`, {});
      await load();
      toast.success("Row duplicated");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Duplicate failed";
      toast.error(msg);
    }
  }, [projectId, load]);

  const handleDeleteRow = useCallback(async (rowId: string) => {
    try {
      await api.delete(`/projects/${projectId}/movie-budget/rows/${rowId}`);
      await load();
      toast.success("Row deleted");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Delete failed";
      toast.error(msg);
    }
  }, [projectId, load]);

  const handleColumnConfigChange = useCallback(
    async (sectionId: string, next: MBColumnDef[]) => {
      try {
        const updated = await api.patch<MBSection>(
          `/projects/${projectId}/movie-budget/sections/${sectionId}`,
          { column_config: next },
        );
        setTabs((prev) =>
          prev.map((t) => ({
            ...t,
            sections: t.sections.map((s) => (s.id === sectionId ? updated : s)),
          })),
        );
        toast.success("Columns updated");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Column update failed";
        toast.error(msg);
      }
    },
    [projectId],
  );

  // ── Tab CRUD ──────────────────────────────────────────────────────────
  const handleCreateTab = useCallback(
    async (body: { display_name: string; start_from: string }) => {
      try {
        const created = await api.post<MBSection>(
          `/projects/${projectId}/movie-budget/sections`,
          body,
        );
        await load();
        setActiveTab(created.tab_key);
        toast.success(`Created '${created.display_name}'`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Create failed";
        toast.error(msg);
        throw err;
      }
    },
    [projectId, load],
  );

  const commitRename = useCallback(async (sectionId: string) => {
    const name = renameDraft.trim();
    setRenamingTab(null);
    if (!name) return;
    try {
      await api.patch(
        `/projects/${projectId}/movie-budget/sections/${sectionId}`,
        { display_name: name },
      );
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Rename failed";
      toast.error(msg);
    }
  }, [projectId, renameDraft, load]);

  const handleHideTab = useCallback(async (sectionId: string) => {
    try {
      await api.patch(
        `/projects/${projectId}/movie-budget/sections/${sectionId}`,
        { is_hidden: true },
      );
      await load();
      toast.success("Tab hidden");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Hide failed";
      toast.error(msg);
    }
  }, [projectId, load]);

  const handleDeleteTab = useCallback(async () => {
    if (!pendingDeleteTab) return;
    try {
      await api.delete(
        `/projects/${projectId}/movie-budget/sections/${pendingDeleteTab.id}`,
      );
      setPendingDeleteTab(null);
      await load();
      toast.success("Tab deleted");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Delete failed";
      toast.error(msg);
    }
  }, [projectId, pendingDeleteTab, load]);

  // ── Tab drag-to-reorder (native HTML5) ───────────────────────────────
  const dragTab = useRef<string | null>(null);
  const onTabDragStart = (key: string) => (e: React.DragEvent) => {
    dragTab.current = key; e.dataTransfer.effectAllowed = "move";
  };
  const onTabDragOver = (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };
  const onTabDrop = (targetKey: string) => async (e: React.DragEvent) => {
    e.preventDefault();
    const src = dragTab.current;
    dragTab.current = null;
    if (!src || src === targetKey) return;

    const arr = [...tabs];
    const si = arr.findIndex((t) => t.tab_key === src);
    const ti = arr.findIndex((t) => t.tab_key === targetKey);
    if (si < 0 || ti < 0) return;
    const [moved] = arr.splice(si, 1);
    arr.splice(ti, 0, moved);

    // Compute new tab_orders and PATCH every section accordingly.
    const ordered = arr.flatMap((t, idx) =>
      t.sections.map((s) => ({ id: s.id, tab_order: idx, section_order: s.section_order })),
    );
    try {
      await api.patch(`/projects/${projectId}/movie-budget/sections/reorder`, { ordered });
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Reorder failed";
      toast.error(msg);
    }
  };

  // ── Manage Sections save (visibility + ordering) ─────────────────────
  const handleSectionsManaged = useCallback(async (next: SectionRowMeta[]) => {
    // Step 1: PATCH each section whose is_hidden differs from the cached one.
    const before = new Map(allSections.map((s) => [s.id, s.is_hidden]));
    for (const s of next) {
      if (before.get(s.id) !== s.is_hidden) {
        await api.patch(`/projects/${projectId}/movie-budget/sections/${s.id}`, {
          is_hidden: s.is_hidden,
        });
      }
    }
    // Step 2: bulk reorder
    await api.patch(`/projects/${projectId}/movie-budget/sections/reorder`, {
      ordered: next.map((s) => ({
        id: s.id, tab_order: s.tab_order, section_order: s.section_order,
      })),
    });
    await load();
    toast.success("Sections updated");
  }, [projectId, allSections, load]);

  // ── Phase 3: template + import handlers ─────────────────────────────
  const handleSaveTemplate = useCallback(
    async ({ name, description, scope }: { name: string; description?: string; scope: "section" | "workbook" }) => {
      const body: Record<string, unknown> = { name, description };
      if (scope === "section" && saveTemplateSection) {
        body.source_section_id = saveTemplateSection.id;
      } else {
        body.project_id = projectId;
      }
      try {
        await api.post("/movie-budget-templates", body);
        toast.success(`Template '${name}' saved`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Save template failed";
        toast.error(msg);
        throw err;
      }
    },
    [projectId, saveTemplateSection],
  );

  const handleApplyTemplate = useCallback(
    async (templateId: string) => {
      try {
        await api.post(
          `/projects/${projectId}/movie-budget/sections/from-template`,
          { template_id: templateId },
        );
        await load();
        toast.success("Template applied");
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Apply template failed";
        toast.error(msg);
        throw err;
      }
    },
    [projectId, load],
  );

  const handleSectionImport = useCallback((sectionId: string) => {
    setImportingSectionId(sectionId);
    importFileRef.current?.click();
  }, []);

  const onImportFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";   // reset so picking the same file twice re-fires
    if (!file || !importingSectionId) return;
    setImportFile(file);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const diff = await api.upload<ImportDiff>(
        `/projects/${projectId}/movie-budget/sections/${importingSectionId}/import?preview=true`,
        fd,
      );
      setImportDiff(diff);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Import preview failed";
      toast.error(msg);
      setImportingSectionId(null);
      setImportFile(null);
    }
  }, [projectId, importingSectionId]);

  const confirmImport = useCallback(async () => {
    if (!importingSectionId || !importFile) return;
    const fd = new FormData();
    fd.append("file", importFile);
    try {
      await api.upload(
        `/projects/${projectId}/movie-budget/sections/${importingSectionId}/import?commit=true`,
        fd,
      );
      await load();
      toast.success("Import applied");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Import commit failed";
      toast.error(msg);
      throw err;
    } finally {
      setImportFile(null);
      setImportingSectionId(null);
      setImportDiff(null);
    }
  }, [projectId, importingSectionId, importFile, load]);

  // ── Global Ctrl+Z for undo ───────────────────────────────────────────
  useEffect(() => {
    if (readOnly) return;
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        const op = undo.undo();
        if (op) {
          e.preventDefault();
          toast(`Undid: ${op.label}`);
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, readOnly]);

  // ── Render ───────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex flex-col h-full">
        <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />
        <div className="flex items-center justify-center flex-1 text-muted-foreground text-[12px]">
          Loading Movie Budget…
        </div>
      </div>
    );
  }

  if (tabs.length === 0) {
    return (
      <div className="flex flex-col h-full">
        <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />
        <div className="flex items-center justify-center flex-1 text-muted-foreground text-[12px]">
          No sections in this workbook.
        </div>
        {!readOnly && (
          <div className="absolute bottom-6 right-6">
            <Button onClick={() => setShowNewTab(true)}>
              <Plus size={14} /> New section
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <ProjectWorkspaceHeader projectId={projectId} backHref={backHref} />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
        <div className="border-b border-border bg-card flex-shrink-0 flex items-center px-6 h-10 gap-1">
          <TabsList className="bg-transparent rounded-none border-b border-transparent gap-1 px-0">
            {tabs.map((t) => {
              const firstSection = t.sections[0];
              const isCustom = firstSection?.section_type === "CUSTOM";
              const isRenaming = renamingTab === t.tab_key;
              return (
                <div
                  key={t.tab_key}
                  className="flex items-center"
                  draggable={!readOnly}
                  onDragStart={onTabDragStart(t.tab_key)}
                  onDragOver={onTabDragOver}
                  onDrop={onTabDrop(t.tab_key)}
                >
                  <TabsTrigger value={t.tab_key} className="text-[12px]">
                    {isRenaming ? (
                      <input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => firstSection && commitRename(firstSection.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.preventDefault(); firstSection && commitRename(firstSection.id); }
                          if (e.key === "Escape") setRenamingTab(null);
                        }}
                        className="bg-transparent border-b border-primary outline-none px-1 text-[12px] w-32"
                      />
                    ) : (
                      <>
                        {t.display_name}
                        {!isCustom && (
                          <span title="Standard section" className="ml-1 text-muted-foreground/30">
                            <Lock size={9} />
                          </span>
                        )}
                      </>
                    )}
                  </TabsTrigger>
                  {!readOnly && !isRenaming && firstSection && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          className="h-6 w-5 inline-flex items-center justify-center text-muted-foreground/60 hover:text-foreground"
                          aria-label={`Actions for ${t.display_name}`}
                        >
                          <MoreVertical size={11} />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-40">
                        <DropdownMenuItem onSelect={() => {
                          setRenameDraft(t.display_name); setRenamingTab(t.tab_key);
                        }} className="text-[12px]">
                          <Pencil size={12} /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => handleHideTab(firstSection.id)}
                          className="text-[12px]"
                        >
                          <EyeOff size={12} /> Hide
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {isCustom ? (
                          <DropdownMenuItem
                            onSelect={() => setPendingDeleteTab(firstSection)}
                            variant="destructive"
                            className="text-[12px]"
                          >
                            <Trash2 size={12} /> Delete
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem disabled className="text-[12px]">
                            <Lock size={12} /> Standard — cannot delete
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              );
            })}
          </TabsList>

          {!readOnly && (
            <div className="ml-auto flex items-center gap-1">
              <Button variant="ghost" size="sm" onClick={() => setShowNewTab(true)} title="New section">
                <Plus size={12} /> Section
              </Button>
              <Button
                variant="ghost" size="sm"
                onClick={() => { loadAllSections(); setShowManageSections(true); }}
                title="Manage sections"
              >
                <Settings2 size={12} />
              </Button>
              <Button
                variant="ghost" size="sm"
                onClick={() => api.download(
                  `/projects/${projectId}/movie-budget.xlsx`,
                  `movie-budget.xlsx`,
                ).catch((e) => toast.error(e instanceof Error ? e.message : "Download failed"))}
                title="Export workbook as .xlsx"
              >
                <Download size={12} />
              </Button>
              <Button
                variant="ghost" size="sm"
                onClick={() => setApplyTemplateOpen(true)}
                title="Apply a template"
              >
                <Bookmark size={12} />
              </Button>
              <Button
                variant="ghost" size="sm"
                onClick={() => { setSaveTemplateSection(null); setSaveTemplateOpen(true); }}
                title="Save entire workbook as template"
              >
                <BookmarkPlus size={12} />
              </Button>
              {undo.canUndo && (
                <Button variant="ghost" size="sm" onClick={() => undo.undo()} title="Undo (Ctrl+Z)">
                  <Undo2 size={12} /> Undo ({undo.size})
                </Button>
              )}
            </div>
          )}
        </div>

        {tabs.map((t) => (
          <TabsContent
            key={t.tab_key}
            value={t.tab_key}
            className="m-0 flex-1 min-h-0 overflow-y-auto"
          >
            <div className="p-4 space-y-4">
              {[...t.sections]
                .sort((a, b) => a.section_order - b.section_order)
                .map((s) => (
                  <MovieBudgetSection
                    key={s.id}
                    section={s}
                    readOnly={readOnly}
                    onSave={handleSectionSave}
                    onColumnConfigChange={handleColumnConfigChange}
                    onDuplicateRow={handleDuplicateRow}
                    onDeleteRow={handleDeleteRow}
                    pushUndo={undo.push}
                    onSaveAsTemplate={(sectionId, label) => {
                      setSaveTemplateSection({ id: sectionId, label });
                      setSaveTemplateOpen(true);
                    }}
                    onImportXlsx={handleSectionImport}
                  />
                ))}
            </div>
          </TabsContent>
        ))}
      </Tabs>

      <NewTabDialog
        open={showNewTab}
        onClose={() => setShowNewTab(false)}
        existingSections={tabs.flatMap((t) => t.sections).map((s) => ({
          id: s.id, display_name: s.display_name,
        }))}
        onCreate={handleCreateTab}
      />

      <ManageSectionsPanel
        open={showManageSections}
        onClose={() => setShowManageSections(false)}
        sections={allSections}
        onSave={handleSectionsManaged}
      />

      <SaveTemplateDialog
        open={saveTemplateOpen}
        onClose={() => { setSaveTemplateOpen(false); setSaveTemplateSection(null); }}
        sectionLabel={saveTemplateSection?.label}
        onSave={handleSaveTemplate}
      />

      <ApplyTemplateDialog
        open={applyTemplateOpen}
        onClose={() => setApplyTemplateOpen(false)}
        onApply={handleApplyTemplate}
      />

      <ImportPreviewDialog
        open={!!importDiff}
        onClose={() => { setImportDiff(null); setImportingSectionId(null); setImportFile(null); }}
        diff={importDiff}
        onConfirm={confirmImport}
      />

      <input
        ref={importFileRef}
        type="file"
        accept=".xlsx"
        className="hidden"
        onChange={onImportFile}
      />

      <AlertDialog open={!!pendingDeleteTab} onOpenChange={() => setPendingDeleteTab(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete '{pendingDeleteTab?.display_name}'?</AlertDialogTitle>
            <AlertDialogDescription>
              All rows in this custom section will be permanently removed. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteTab}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
