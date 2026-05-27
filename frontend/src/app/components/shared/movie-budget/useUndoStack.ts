"use client";

import { useCallback, useRef, useState } from "react";

export interface UndoOp {
  /** Human-readable label for the banner / toast. */
  label: string;
  /** Pure function that reverts the local state. */
  revert: () => void;
}

const MAX_OPS = 20;

/** Tiny client-side undo stack for structural mutations on a sheet.
 *  Cell edits use the existing dirty-track + Save All — not this. */
export function useUndoStack() {
  const stack = useRef<UndoOp[]>([]);
  const [, force] = useState(0);

  const push = useCallback((op: UndoOp) => {
    stack.current.push(op);
    if (stack.current.length > MAX_OPS) stack.current.shift();
    force((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const op = stack.current.pop();
    if (!op) return null;
    try { op.revert(); } catch { /* ignore */ }
    force((n) => n + 1);
    return op;
  }, []);

  const clear = useCallback(() => {
    stack.current.length = 0;
    force((n) => n + 1);
  }, []);

  return {
    push,
    undo,
    clear,
    size: stack.current.length,
    canUndo: stack.current.length > 0,
  };
}
