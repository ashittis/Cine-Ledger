"""Merged Group / Head / Sub-Head taxonomy helpers.

Static taxonomy lives in `app.constants.expense_taxonomy`. Each project may
extend it via Project.custom_taxonomy (JSONB) with the shape:
    { "heads": ["NEW HEAD"], "subheads": { "HEAD": ["SUB A", ...] },
      "head_groups": { "NEW HEAD": "CUSTOM GROUP" } }

A (head, sub_head) pair is valid for a project if either:
  (a) the static taxonomy admits it, or
  (b) the project's custom_taxonomy admits it.

Use these helpers from any router that needs project-aware validation of
budget-line / entry classification fields.
"""
from typing import Iterable

from app.constants.expense_taxonomy import (
    GROUPS as STATIC_GROUPS,
    GROUP_TO_HEADS as STATIC_GROUP_TO_HEADS,
    HEAD_TO_GROUP as STATIC_HEAD_TO_GROUP,
    HEADS as STATIC_HEADS,
    SUBHEADS as STATIC_SUBHEADS,
    PHASES,
    DEFAULT_PHASE,
    is_valid_pair,
)


def _norm(s: str) -> str:
    return (s or "").strip()


def merged_groups(project_custom: dict | None) -> list[str]:
    """Static groups plus any project-scoped custom groups, deduplicated."""
    extra_heads = (project_custom or {}).get("heads", []) or []
    extra_groups_raw = (project_custom or {}).get("head_groups", {}) or {}
    extra_group_values = set(_norm(g) for g in extra_groups_raw.values() if _norm(g))
    static_group_set = {g.casefold() for g in STATIC_GROUPS}
    out = list(STATIC_GROUPS)
    seen: set[str] = set(g.casefold() for g in STATIC_GROUPS)
    for g in extra_group_values:
        if g.casefold() not in seen:
            seen.add(g.casefold())
            out.append(g)
    return out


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


def merged_heads_for_group(project_custom: dict | None, group: str) -> list[str]:
    """All heads belonging to `group` (static + project-custom)."""
    g = _norm(group)
    static = STATIC_GROUP_TO_HEADS.get(g, [])
    extra_all = (project_custom or {}).get("heads", []) or []
    extra_groups = (project_custom or {}).get("head_groups", {}) or {}
    out = list(static)
    seen = {h.casefold() for h in static}
    for h in extra_all:
        n = _norm(h)
        if not n or n.casefold() in seen:
            continue
        assigned_group = _norm(extra_groups.get(n, ""))
        if assigned_group.casefold() == g.casefold():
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


def group_of_head(project_custom: dict | None, head: str) -> str | None:
    """Return the group for a given head (static or custom)."""
    h = _norm(head)
    if h in STATIC_HEAD_TO_GROUP:
        return STATIC_HEAD_TO_GROUP[h]
    extra_groups = (project_custom or {}).get("head_groups", {}) or {}
    return _norm(extra_groups.get(h, "")) or None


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
    head_groups: dict[str, str] | None = None,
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

    # Phase assignment for custom heads only.
    incoming_phases = head_phases or {}
    out_phases: dict[str, str] = {}
    for head in out_heads:
        raw = incoming_phases.get(head, "")
        phase = raw if raw in PHASES else DEFAULT_PHASE
        out_phases[head] = phase

    # Group assignment for custom heads.
    incoming_groups = head_groups or {}
    out_groups: dict[str, str] = {}
    for head in out_heads:
        raw = _norm(incoming_groups.get(head, ""))
        out_groups[head] = raw if raw else ""

    return {
        "heads": out_heads,
        "subheads": out_subheads,
        "head_phases": out_phases,
        "head_groups": out_groups,
    }
