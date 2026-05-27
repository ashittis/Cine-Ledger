"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/app/lib/api";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Label } from "@/app/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/app/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog";
import { toast } from "sonner";
import { Pencil, Trash2, Layers, FileText } from "lucide-react";

interface TemplateMeta {
  id: string;
  name: string;
  description: string | null;
  is_workbook: boolean;
  created_by_id: string;
  updated_at: string;
}

export function AdminTemplatesTab() {
  const [items, setItems] = useState<TemplateMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<TemplateMeta | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [pendingDelete, setPendingDelete] = useState<TemplateMeta | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<TemplateMeta[]>("/movie-budget-templates", { fresh: true });
      setItems(data);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveEdit = async () => {
    if (!editing) return;
    try {
      await api.patch(`/movie-budget-templates/${editing.id}`, {
        name: editName.trim(), description: editDesc.trim() || null,
      });
      toast.success("Template updated");
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await api.delete(`/movie-budget-templates/${pendingDelete.id}`);
      toast.success("Template deleted");
      setPendingDelete(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  if (loading) {
    return <p className="text-center text-[12px] text-muted-foreground py-12">Loading templates…</p>;
  }
  if (items.length === 0) {
    return (
      <p className="text-center text-[12px] text-muted-foreground py-12">
        No movie-budget templates saved yet. Create one from any project's Movie Budget page.
      </p>
    );
  }

  return (
    <div className="bg-card rounded-lg border border-border overflow-x-auto">
      <table className="w-full min-w-[600px]">
        <thead className="sticky top-0 z-10">
          <tr className="border-b border-border">
            {["Name", "Type", "Description", "Updated"].map((h) => (
              <th key={h} className="text-left px-3 h-9 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-secondary/95 backdrop-blur">
                {h}
              </th>
            ))}
            <th className="text-right px-3 h-9 text-[10px] uppercase tracking-[0.04em] font-medium text-muted-foreground bg-secondary/95 backdrop-blur">
              Actions
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id} className="border-b border-border hover:bg-secondary/20">
              <td className="px-3 py-2 text-[13px] font-medium">{t.name}</td>
              <td className="px-3 py-2 text-[12px]">
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  {t.is_workbook
                    ? <><Layers size={11} className="text-blue-600" /> Workbook</>
                    : <><FileText size={11} /> Section</>}
                </span>
              </td>
              <td className="px-3 py-2 text-[12px] text-muted-foreground max-w-[400px] truncate">
                {t.description ?? "—"}
              </td>
              <td className="px-3 py-2 text-[12px] text-muted-foreground">
                {new Date(t.updated_at).toLocaleDateString()}
              </td>
              <td className="px-3 py-2 text-right">
                <div className="inline-flex gap-1">
                  <button
                    onClick={() => {
                      setEditing(t); setEditName(t.name); setEditDesc(t.description ?? "");
                    }}
                    className="h-6 w-6 rounded hover:bg-secondary text-muted-foreground hover:text-foreground inline-flex items-center justify-center"
                    title="Rename"
                  >
                    <Pencil size={11} />
                  </button>
                  <button
                    onClick={() => setPendingDelete(t)}
                    className="h-6 w-6 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive inline-flex items-center justify-center"
                    title="Delete"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit template</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Name</Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Description</Label>
              <Input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={!editName.trim()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!pendingDelete} onOpenChange={() => setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete '{pendingDelete?.name}'?</AlertDialogTitle>
            <AlertDialogDescription>
              The template will be removed permanently. Projects that already applied this template are unaffected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
