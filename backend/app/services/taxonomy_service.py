"""Merged Head / Sub-Head taxonomy helpers.

Static taxonomy lives in `app.constants.expense_taxonomy`. Each project may
extend it via Project.custom_taxonomy (JSONB) with the shape:
    { "heads": ["NEW HEAD"], "subheads": { "HEAD": ["SUB A", ...] } }

A (head, sub_head) pair is valid for a project if either:
  (a) the static taxonomy admits it, or
  (b) the project's custom_taxonomy admits it.

Use these helpers from any router that needs project-aware validation of
budget-line / entry classification fields.
"""
from typing import Iterable

from app.constants.expense_taxonomy import (
    HEADS as STATIC_HEADS,
    SUBHEADS as STATIC_SUBHEADS,
    PHASES,
    is_valid_pair,
)

DEFAULT_PHASE = "Pre Production"


def _norm(s: str) -> str:
    return (s or "").strip()


def merged_heads(project_custom: dict | None) -> list[str]:
    """Return the static HEADS plus any project-scoped extras, dedup case-insensitive."""
    extra = (project_custom or {}).get("heads", []) or []
    seen: set[str] = {h.casefold() for h in STATIC_HEADS}
    out: list[str] = list(STATIC_HEADS)
    for h in extra:
        n = _norm(h)
        if n and n.casefold() not in seen:
            seen.add(n.casefold())
            out.append(n)
    return out


def merged_subheads(project_custom: dict | None, head: str) -> list[str]:
    """Subheads under `head` from static + project-scoped extras (dedup, case-insensitive)."""
    static = STATIC_SUBHEADS.get(head, []) or []
    extra = ((project_custom or {}).get("subheads") or {}).get(head, []) or []
    seen: set[str] = {s.casefold() for s in static}
    out: list[str] = list(static)
    for s in extra:
        n = _norm(s)
        if n and n.casefold() not in seen:
            seen.add(n.casefold())
            out.append(n)
    return out


def is_valid_head_for_project(project_custom: dict | None, head: str) -> bool:
    h = _norm(head)
    if not h:
        return False
    return h in merged_heads(project_custom)


def merged_pair_valid(project_custom: dict | None, head: str, sub_head: str) -> bool:
    """True when (head, sub_head) is admitted by static taxonomy OR the project's
    custom_taxonomy."""
    h = _norm(head)
    s = _norm(sub_head)
    if not h or not s:
        return False
    if is_valid_pair(h, s):
        return True
    return s in merged_subheads(project_custom, h)


def normalize_taxonomy_update(
    heads: Iterable[str] | None,
    subheads: dict[str, list[str]] | None,
    head_phases: dict[str, str] | None = None,
) -> dict:
    """Trim, drop blanks, dedup case-insensitively, and reject names that already
    exist in the static taxonomy (so we don't shadow). Phases that aren't in
    the canonical PHASES list are dropped. Custom heads without an explicit
    phase fall back to DEFAULT_PHASE so the Budget Breakdown UI always has
    a bucket to render them under. Returns a clean dict ready to be stored
    on Project.custom_taxonomy."""
    static_heads_lc = {h.casefold() for h in STATIC_HEADS}
    out_heads: list[str] = []
    seen_heads: set[str] = set()
    for h in (heads or []):
        n = _norm(h)
        if not n or n.casefold() in seen_heads or n.casefold() in static_heads_lc:
            continue
        seen_heads.add(n.casefold())
        out_heads.append(n)

    out_subheads: dict[str, list[str]] = {}
    valid_parents = set(STATIC_HEADS) | set(out_heads)
    for parent, subs in (subheads or {}).items():
        parent_n = _norm(parent)
        if parent_n not in valid_parents:
            continue
        static_subs_lc = {s.casefold() for s in STATIC_SUBHEADS.get(parent_n, [])}
        clean: list[str] = []
        seen_subs: set[str] = set()
        for s in (subs or []):
            n = _norm(s)
            if not n or n.casefold() in seen_subs or n.casefold() in static_subs_lc:
                continue
            seen_subs.add(n.casefold())
            clean.append(n)
        if clean:
            out_subheads[parent_n] = clean

    # Phase assignment for custom heads only. Static heads are already
    # mapped via HEAD_TO_PHASE — storing them here would be redundant and
    # would risk drift.
    incoming_phases = head_phases or {}
    out_phases: dict[str, str] = {}
    for head in out_heads:
        raw = incoming_phases.get(head, "")
        phase = raw if raw in PHASES else DEFAULT_PHASE
        out_phases[head] = phase

    return {
        "heads": out_heads,
        "subheads": out_subheads,
        "head_phases": out_phases,
    }
