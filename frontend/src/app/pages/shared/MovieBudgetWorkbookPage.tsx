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
  Download, MapPin, ListTree,
} from "lucide-react";
import { ManageTaxonomyDialog } from "@/app/components/shared/ManageTaxonomyDialog";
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
import { ConsolidatedBlock } from "@/app/components/shared/movie-budget/ConsolidatedBlock";
import {
  ArtistBreakdownSection,
  type ArtistBreakdownData,
} from "@/app/components/shared/movie-budget/ArtistBreakdownSection";
import { AddLocationBlockDialog } from "@/app/components/shared/movie-budget/AddLocationBlockDialog";
import { useUndoStack } from "@/app/components/shared/movie-budget/useUndoStack";
import { useProjectTaxonomy } from "@/app/hooks/useProjectTaxonomy";

interface WorkbookTab {
  tab_key: string;
  display_name: string;
  tab_order: number;
  sections: MBSection[];
}

interface WorkbookOut {
  project_id: string;
  tabs: WorkbookTab[];
  estimate_by_head: Record<string, number>;
  spent_by_head: Record<string, number>;
  spent_by_head_sub: Record<string, Record<string, number>>;
  spent_by_head_sub_loc: Record<string, Record<string, Record<string, number>>>;
  artist_breakdown: ArtistBreakdownData;
}

const EMPTY_BREAKDOWN: ArtistBreakdownData = {
  groups: [], total_budgeted: 0, total_spent: 0, total_remaining: 0,
};

// Roles allowed to edit the workbook. Aligns with backend _EDIT_ROLES in
// routers/movie_budget.py — the accounts side (Accountant + Accounts Team +
// Admin) edits; Producer / CEO / Finance Controller see a read-only sheet.
const EDITABLE_ROLES = new Set(["accountant", "accounts_team", "admin"]);

export function MovieBudgetWorkbookPage() {
  const { user } = useAuth();
  const { projectId } = useParams() as { projectId: string };
  const backHref =
    user?.role === "accounts_team" ? "/accounts-team"
    : user?.role === "ceo" ? "/ceo"
    : user?.role === "finance_controller" ? "/finance-controller"
    : "/accountant";
  const readOnly = !user || !EDITABLE_ROLES.has(user.role);
  const taxonomy = useProjectTaxonomy(projectId);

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

  // v2 — live actuals from the workbook response.
  const [estimateByHead, setEstimateByHead] = useState<Record<string, number>>({});
  const [spentByHead, setSpentByHead] = useState<Record<string, number>>({});
  const [spentByHeadSub, setSpentByHeadSub] = useState<Record<string, Record<string, number>>>({});
  const [spentByHeadSubLoc, setSpentByHeadSubLoc] = useState<Record<string, Record<string, Record<string, number>>>>({});
  const [artistBreakdown, setArtistBreakdown] = useState<ArtistBreakdownData>(EMPTY_BREAKDOWN);
  // "Add location" dialog — opened for a specific tab.
  const [addLocationTab, setAddLocationTab] = useState<WorkbookTab | null>(null);
  // Delete-location-block confirm.
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<MBSection | null>(null);
  // Manage custom taxonomy (rename/delete custom heads + sub-heads).
  const [showManageTaxonomy, setShowManageTaxonomy] = useState(false);

  const undo = useUndoStack();

  // ── Workbook fetch ───────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await api.get<WorkbookOut>(`/projects/${projectId}/movie-budget`);
      setTabs(data.tabs);
      setEstimateByHead(data.estimate_by_head ?? {});
      setSpentByHead(data.spent_by_head ?? {});
      setSpentByHeadSub(data.spent_by_head_sub ?? {});
      setSpentByHeadSubLoc(data.spent_by_head_sub_loc ?? {});
      setArtistBreakdown(data.artist_breakdown ?? EMPTY_BREAKDOWN);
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
      // Replace temp ids with real UUIDs client-side so group_id references
      // between new rows (GROUP_HEADER ↔ DATA/TOTAL) survive the save.
      const idMap = new Map<string, string>();
      for (const r of rows) {
        if (r.id.startsWith("tmp_")) idMap.set(r.id, crypto.randomUUID());
      }
      const payload = {
        rows: rows.map((r) => {
          const custom_fields: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(r.extras ?? {})) {
            if (k.startsWith("monthly_") || k.startsWith("custom_")) {
              custom_fields[k] = v;
            }
          }
          return {
            id: idMap.get(r.id) ?? r.id,
            row_order: r.row_order,
            row_type: r.row_type,
            group_id: r.group_id ? (idMap.get(r.group_id) ?? r.group_id) : null,
            acct_number: r.acct_number,
            head_of_expense: r.head_of_expense,
            sub_head_of_expense: r.sub_head_of_expense,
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
      // Rename the TAB label (not the section heading) — location blocks
      // keep their own display_name (the location heading).
      await api.patch(
        `/projects/${projectId}/movie-budget/sections/${sectionId}`,
        { tab_label: name },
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

  // ── v2: location blocks ───────────────────────────────────────────────
  /** Heads available on a tab — distinct heads of its sections' rows (plus
   *  LOCATION_BLOCK sections' taxonomy_head). Drives the Add-location dialog. */
  const tabHeads = useCallback((t: WorkbookTab): string[] => {
    const heads: string[] = [];
    const seen = new Set<string>();
    for (const s of t.sections) {
      if (s.taxonomy_head && !seen.has(s.taxonomy_head)) {
        seen.add(s.taxonomy_head);
        heads.push(s.taxonomy_head);
      }
      for (const r of s.rows) {
        if (r.head_of_expense && !seen.has(r.head_of_expense)) {
          seen.add(r.head_of_expense);
          heads.push(r.head_of_expense);
        }
      }
    }
    return heads;
  }, []);

  const handleRenameSection = useCallback(
    async (sectionId: string, name: string) => {
      try {
        await api.patch(`/projects/${projectId}/movie-budget/sections/${sectionId}`, {
          display_name: name,
        });
        await load();
        toast.success("Renamed");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Rename failed");
      }
    },
    [projectId, load],
  );

  const handleDeleteBlock = useCallback(async () => {
    if (!pendingDeleteBlock) return;
    try {
      await api.delete(
        `/projects/${projectId}/movie-budget/sections/${pendingDeleteBlock.id}`,
      );
      setPendingDeleteBlock(null);
      await load();
      toast.success("Location block deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  }, [projectId, pendingDeleteBlock, load]);

  const handleAddLocationBlock = useCallback(
    async (locationName: string, head: string) => {
      if (!addLocationTab) return;
      // Single-head tabs (Art / Action / Songs) add an in-tab location block.
      // Multi-head tabs (Shooting / Pre-Prod / Post) clone the whole template
      // into a NEW tab ("Shooting (Mumbai)") scoped to the location.
      const multiHead = tabHeads(addLocationTab).length > 1;
      try {
        await api.post(`/projects/${projectId}/movie-budget/sections`, multiHead
          ? {
              display_name: locationName,
              tab_key: addLocationTab.tab_key,
              kind: "location_tab",
            }
          : {
              display_name: locationName,
              tab_key: addLocationTab.tab_key,
              kind: "location_block",
              taxonomy_head: head,
            });
        await load();
        toast.success(multiHead
          ? `Location tab '${locationName}' added`
          : `Location block '${locationName}' added`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not add location";
        toast.error(msg);
        throw err;
      }
    },
    [projectId, addLocationTab, load, tabHeads],
  );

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
                onClick={() => setShowManageTaxonomy(true)}
                title="Manage custom taxonomy — rename or delete custom heads and sub-heads"
              >
                <ListTree size={12} />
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
              {undo.canUndo && (
                <Button variant="ghost" size="sm" onClick={() => undo.undo()} title="Undo (Ctrl+Z)">
                  <Undo2 size={12} /> Undo ({undo.size})
                </Button>
              )}
            </div>
          )}
        </div>

        {tabs.map((t) => {
          const sorted = [...t.sections].sort((a, b) => a.section_order - b.section_order);
          const locationBlocks = sorted.filter((s) => s.section_type === "LOCATION_BLOCK");
          const heads = tabHeads(t);
          // The taxonomy group this tab budgets — drives "Add Head of Expense".
          const tabGroup = heads.length ? taxonomy.getGroupForHead(heads[0]) : "";
          const isTaxonomyTab = heads.length > 0;
          return (
            <TabsContent
              key={t.tab_key}
              value={t.tab_key}
              className="m-0 flex-1 min-h-0 overflow-y-auto"
            >
              <div className="p-4 space-y-4">
                {/* Consolidated rollup across location blocks (Art / Action /
                    Songs, or any tab the user added locations to). */}
                {locationBlocks.length > 0 && (
                  <ConsolidatedBlock
                    sections={locationBlocks}
                    spentByHeadSub={spentByHeadSub}
                  />
                )}

                {!readOnly && isTaxonomyTab && t.tab_key !== "summary" && (
                  <div className="flex justify-end">
                    <Button
                      variant="outline" size="sm"
                      onClick={() => setAddLocationTab(t)}
                      title="Add a location — small tabs add an in-tab block; big tabs (Shooting/Pre-Prod/Post) create a new location tab from the full template"
                    >
                      <MapPin size={12} /> Add location
                    </Button>
                  </div>
                )}

                {sorted.map((s) => {
                  if (s.section_type === "ARTIST_BREAKDOWN") {
                    return <ArtistBreakdownSection key={s.id} data={artistBreakdown} />;
                  }
                  const isSummary = s.section_type === "SUMMARY";
                  const isLocationBlock = s.section_type === "LOCATION_BLOCK";
                  // Every taxonomy section is location-aware: a located section
                  // (block or location tab) scopes spend to its location; a base
                  // un-located tab uses the "" key (general spend only).
                  const isTaxonomyDetail = s.section_type === "DETAIL" || isLocationBlock;
                  return (
                    <MovieBudgetSection
                      key={s.id}
                      section={s}
                      readOnly={readOnly || isSummary}
                      onSave={handleSectionSave}
                      onColumnConfigChange={handleColumnConfigChange}
                      onDuplicateRow={handleDuplicateRow}
                      onDeleteRow={handleDeleteRow}
                      pushUndo={undo.push}
                      estimateByHead={estimateByHead}
                      spentByHead={spentByHead}
                      spentByHeadSub={spentByHeadSub}
                      locationSpent={isTaxonomyDetail ? spentByHeadSubLoc : undefined}
                      locationName={isTaxonomyDetail ? (s.location ?? "") : undefined}
                      taxonomy={isTaxonomyTab ? taxonomy : undefined}
                      groupName={isTaxonomyTab ? tabGroup : null}
                      onRenameSection={handleRenameSection}
                      onDeleteSection={setPendingDeleteBlock}
                    />
                  );
                })}
              </div>
            </TabsContent>
          );
        })}
      </Tabs>

      <NewTabDialog
        open={showNewTab}
        onClose={() => setShowNewTab(false)}
        existingSections={tabs
          .map((t) => {
            // One copy-template per tab (skip the empty Artist Breakdown).
            const src = t.sections.find((s) => s.section_type !== "ARTIST_BREAKDOWN");
            return src ? { id: src.id, display_name: t.display_name } : null;
          })
          .filter((x): x is { id: string; display_name: string } => !!x)}
        onCreate={handleCreateTab}
      />

      <ManageSectionsPanel
        open={showManageSections}
        onClose={() => setShowManageSections(false)}
        sections={allSections}
        onSave={handleSectionsManaged}
      />

      <AddLocationBlockDialog
        open={!!addLocationTab}
        onClose={() => setAddLocationTab(null)}
        heads={addLocationTab ? tabHeads(addLocationTab) : []}
        onCreate={handleAddLocationBlock}
      />

      <ManageTaxonomyDialog
        open={showManageTaxonomy}
        onClose={() => setShowManageTaxonomy(false)}
        projectId={projectId}
        onChanged={load}
      />

      <AlertDialog open={!!pendingDeleteBlock} onOpenChange={() => setPendingDeleteBlock(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete location block '{pendingDeleteBlock?.display_name}'?</AlertDialogTitle>
            <AlertDialogDescription>
              All budget rows in this location block will be permanently removed.
              Spent amounts are unaffected (they come from PAID PRs). This cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteBlock}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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
