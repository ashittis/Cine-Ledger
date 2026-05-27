"use client";

import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubTrigger, DropdownMenuSubContent,
} from "@/app/components/ui/dropdown-menu";
import { MoreHorizontal, Copy, Palette, StickyNote, ArrowUp, ArrowDown, MoveRight, Trash2, Lock } from "lucide-react";
import { COLOR_SWATCHES } from "./AddGroupDialog";
import type { MBRow } from "./MovieBudgetSection";

interface GroupOption { id: string; display_name: string; }

interface Props {
  row: MBRow;
  groups: GroupOption[];
  onDuplicate: (row: MBRow) => void;
  onHighlight: (row: MBRow, color: string | null) => void;
  onEditNote: (row: MBRow) => void;
  onMove: (row: MBRow, direction: "up" | "down") => void;
  onMoveToGroup: (row: MBRow, groupId: string | null) => void;
  onDelete: (row: MBRow) => void;
}

export function RowActionsMenu({
  row, groups, onDuplicate, onHighlight, onEditNote, onMove, onMoveToGroup, onDelete,
}: Props) {
  if (row.is_locked) {
    return (
      <button
        className="h-6 w-6 inline-flex items-center justify-center text-muted-foreground/40"
        title="Standard format row — add custom rows around it instead."
        aria-disabled
      >
        <Lock size={11} />
      </button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
          aria-label="Row actions"
        >
          <MoreHorizontal size={13} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onSelect={() => onDuplicate(row)} className="text-[12px]">
          <Copy size={12} /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="text-[12px]">
            <Palette size={12} /> Highlight
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {COLOR_SWATCHES.map((sw) => (
              <DropdownMenuItem
                key={sw.value}
                onSelect={() => onHighlight(row, sw.value === "none" ? null : sw.value)}
                className="text-[12px]"
              >
                <span className={`inline-block h-3 w-3 rounded ${sw.bg} mr-2`} /> {sw.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={() => onEditNote(row)} className="text-[12px]">
          <StickyNote size={12} /> {row.note ? "Edit note" : "Add note"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onMove(row, "up")} className="text-[12px]">
          <ArrowUp size={12} /> Move up
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onMove(row, "down")} className="text-[12px]">
          <ArrowDown size={12} /> Move down
        </DropdownMenuItem>
        {groups.length > 0 && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="text-[12px]">
              <MoveRight size={12} /> Move to group
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {groups.map((g) => (
                <DropdownMenuItem
                  key={g.id}
                  onSelect={() => onMoveToGroup(row, g.id)}
                  disabled={g.id === row.group_id}
                  className="text-[12px]"
                >
                  {g.display_name}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => onMoveToGroup(row, null)}
                className="text-[12px]"
              >
                (No group)
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => onDelete(row)}
          variant="destructive"
          className="text-[12px]"
        >
          <Trash2 size={12} /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
