"use client";

import { useCallback, useEffect, useState } from "react";
import { api, bustCachePath } from "@/app/lib/api";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/app/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { toast } from "sonner";
import { Pencil, Trash2, Check, X, ListTree } from "lucide-react";

interface CustomTaxonomy {
  heads: string[];
  subheads: Record<string, string[]>;
  head_phases: Record<string, string>;
  head_groups: Record<string, string>;
}

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** Called after any rename/delete so the parent can reload its data. */
  onChanged?: () => void;
}

type Target =
  | { kind: "head"; name: string }
  | { kind: "subhead"; head: string; name: string };

/**
 * Manage the project's CUSTOM taxonomy entries: rename or delete custom heads
 * and sub-heads. Renames cascade into entries, vendor/inventory lines, the
 * Total Movie Budget and the Movie Budget workbook; deletes are refused while
 * anything still references the entry. Static taxonomy is fixed and not shown.
 */
export function ManageTaxonomyDialog({ open, onClose, projectId, onChanged }: Props) {
  const [custom, setCustom] = useState<CustomTaxonomy | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<Target | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Target | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<CustomTaxonomy>(
        `/projects/${projectId}/custom-taxonomy`, { fresh: true },
      );
      setCustom({
        heads: data.heads ?? [],
        subheads: data.subheads ?? {},
        head_phases: data.head_phases ?? {},
        head_groups: data.head_groups ?? {},
      });
    } catch {
      setCustom({ heads: [], subheads: {}, head_phases: {}, head_groups: {} });
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) { setRenaming(null); setPendingDelete(null); void load(); }
  }, [open, load]);

  const afterMutation = useCallback(async () => {
    bustCachePath(`/projects/${projectId}/custom-taxonomy`);
    await load();
    onChanged?.();
  }, [projectId, load, onChanged]);

  const commitRename = useCallback(async () => {
    if (!renaming) return;
    const next = renameDraft.trim();
    if (!next || next === renaming.name) { setRenaming(null); return; }
    setBusy(true);
    try {
      await api.post(`/projects/${projectId}/custom-taxonomy/rename`, {
        kind: renaming.kind,
        head: renaming.kind === "subhead" ? renaming.head : undefined,
        old: renaming.name,
        new: next,
      });
      toast.success(`Renamed to '${next}' — updated everywhere it was used`);
      setRenaming(null);
      await afterMutation();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rename failed");
    } finally {
      setBusy(false);
    }
  }, [renaming, renameDraft, projectId, afterMutation]);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await api.post(`/projects/${projectId}/custom-taxonomy/delete`, {
        kind: pendingDelete.kind,
        head: pendingDelete.kind === "subhead" ? pendingDelete.head : undefined,
        name: pendingDelete.name,
      });
      toast.success(`Deleted '${pendingDelete.name}'`);
      setPendingDelete(null);
      await afterMutation();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
      setPendingDelete(null);
    } finally {
      setBusy(false);
    }
  }, [pendingDelete, projectId, afterMutation]);

  const renderRow = (target: Target, label: string, hint?: string) => {
    const isRenaming =
      renaming &&
      renaming.kind === target.kind &&
      renaming.name === target.name &&
      (renaming.kind !== "subhead" || target.kind !== "subhead" || renaming.head === target.head);
    return (
      <div
        key={`${target.kind}:${"head" in target ? target.head + ":" : ""}${target.name}`}
        className="flex items-center gap-2 px-3 py-1.5 rounded border border-border/60 bg-secondary/20"
      >
        {isRenaming ? (
          <>
            <Input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); void commitRename(); }
                if (e.key === "Escape") setRenaming(null);
              }}
              className="h-7 text-[12px] flex-1"
            />
            <button onClick={() => void commitRename()} disabled={busy} title="Save"
              className="text-emerald-700 hover:text-emerald-800">
              <Check size={14} />
            </button>
            <button onClick={() => setRenaming(null)} title="Cancel"
              className="text-muted-foreground hover:text-foreground">
              <X size={14} />
            </button>
          </>
        ) : (
          <>
            <span className="flex-1 text-[12px] truncate">{label}</span>
            {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
            <button
              onClick={() => { setRenaming(target); setRenameDraft(target.name); }}
              title="Rename — cascades into entries, vendors and budgets"
              className="text-muted-foreground hover:text-foreground"
            >
              <Pencil size={13} />
            </button>
            <button
              onClick={() => setPendingDelete(target)}
              title="Delete (refused while still in use)"
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>
    );
  };

  const hasAny =
    !!custom &&
    (custom.heads.length > 0 || Object.values(custom.subheads).some((s) => s.length > 0));

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ListTree size={15} /> Manage custom taxonomy
            </DialogTitle>
            <DialogDescription className="text-[12px]">
              Rename or delete the heads and sub-heads this project added on top
              of the standard taxonomy. Renames update every entry, vendor and
              budget row that used the old name; deletes are blocked while the
              entry is still in use. Standard taxonomy entries are fixed.
            </DialogDescription>
          </DialogHeader>

          {loading || !custom ? (
            <p className="text-[12px] text-muted-foreground py-6 text-center">Loading…</p>
          ) : !hasAny ? (
            <p className="text-[12px] text-muted-foreground py-6 text-center">
              No custom heads or sub-heads yet. Add them from the Movie Budget
              (Add Row / Head of Expense) or any taxonomy dropdown.
            </p>
          ) : (
            <div className="space-y-4">
              {custom.heads.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
                    Custom heads of expense
                  </p>
                  <div className="space-y-1">
                    {custom.heads.map((h) =>
                      renderRow({ kind: "head", name: h }, h, custom.head_groups[h] || undefined),
                    )}
                  </div>
                </div>
              )}
              {Object.entries(custom.subheads)
                .filter(([, subs]) => subs.length > 0)
                .map(([head, subs]) => (
                  <div key={head}>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
                      Custom sub-heads · {head}
                    </p>
                    <div className="space-y-1">
                      {subs.map((s) => renderRow({ kind: "subhead", head, name: s }, s))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete '{pendingDelete?.name}'?</AlertDialogTitle>
            <AlertDialogDescription>
              The {pendingDelete?.kind === "head" ? "head of expense" : "sub-head"} is
              removed from this project&apos;s taxonomy and its Movie Budget rows are
              removed. If any entry, vendor or budget line still uses it, the delete
              is refused and nothing changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()} disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {busy ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
