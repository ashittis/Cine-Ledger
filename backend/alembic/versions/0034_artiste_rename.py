"""Group rename: "ABOVE THE LINE (ATL)" → "ARTISTE" (data-preserving)

Revision ID: 0034_artiste_rename
Revises: 0033_movie_budget_v2
Create Date: 2026-06-12

The group string is never stored on entries/budget lines (it derives from the
head), but it IS persisted in the Movie Budget workbook:
  - Summary HEADER row descriptions (= the group name, used by
    ensure_summary_rows matching)
  - Summary group-TOTAL row descriptions ("TOTAL — <group>")
  - the ATL tab's tab_label ("ATL — Artists" → "Artiste")
  - projects.custom_taxonomy.head_groups values for custom heads

This migration updates those strings in place — no reseed, all entered
amounts stay.
"""
import json

import sqlalchemy as sa
from alembic import op

revision = "0034_artiste_rename"
down_revision = "0033_movie_budget_v2"
branch_labels = None
depends_on = None

OLD = "ABOVE THE LINE (ATL)"
NEW = "ARTISTE"


def _rekey_head_groups(conn, old: str, new: str) -> None:
    rows = conn.execute(
        sa.text("SELECT id, custom_taxonomy FROM projects WHERE custom_taxonomy IS NOT NULL")
    ).fetchall()
    for pid, tax in rows:
        if not tax:
            continue
        head_groups = tax.get("head_groups")
        if not isinstance(head_groups, dict):
            continue
        changed = False
        for head, group in list(head_groups.items()):
            if group == old:
                head_groups[head] = new
                changed = True
        if changed:
            conn.execute(
                sa.text("UPDATE projects SET custom_taxonomy = :tax WHERE id = :pid"),
                {"tax": json.dumps(tax), "pid": pid},
            )


def upgrade() -> None:
    op.execute(
        f"UPDATE movie_budget_rows SET description = '{NEW}' "
        f"WHERE row_type = 'HEADER' AND description = '{OLD}'"
    )
    op.execute(
        f"UPDATE movie_budget_rows SET description = 'TOTAL — {NEW}' "
        f"WHERE row_type = 'TOTAL' AND description = 'TOTAL — {OLD}'"
    )
    op.execute(
        "UPDATE movie_budget_sections SET tab_label = 'Artiste' WHERE tab_key = 'atl'"
    )
    _rekey_head_groups(op.get_bind(), OLD, NEW)


def downgrade() -> None:
    op.execute(
        f"UPDATE movie_budget_rows SET description = '{OLD}' "
        f"WHERE row_type = 'HEADER' AND description = '{NEW}'"
    )
    op.execute(
        f"UPDATE movie_budget_rows SET description = 'TOTAL — {OLD}' "
        f"WHERE row_type = 'TOTAL' AND description = 'TOTAL — {NEW}'"
    )
    op.execute(
        "UPDATE movie_budget_sections SET tab_label = 'ATL — Artists' WHERE tab_key = 'atl'"
    )
    _rekey_head_groups(op.get_bind(), NEW, OLD)
