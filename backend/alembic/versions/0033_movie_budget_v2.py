"""Movie Budget v2 — taxonomy-wired 8-tab workbook

Revision ID: 0033_movie_budget_v2
Revises: 0032_pr_ho_expense
Create Date: 2026-06-12

1. New moviebudgetsectiontype values: DETAIL, LOCATION_BLOCK, ARTIST_BREAKDOWN.
2. New columns: movie_budget_rows.head_of_expense / sub_head_of_expense;
   movie_budget_sections.taxonomy_head / tab_label / seed_version.
3. Wipes all existing movie-budget sections (approved reset — the workbook is
   reseeded to the new structure on next access; vendor registration, entries
   and PRs are untouched).
4. Taxonomy rename: head "Key Talent" → "Main Talent" across entries,
   budget_lines, total_movie_budget_lines and projects.custom_taxonomy.
"""
import json

import sqlalchemy as sa
from alembic import op

revision = "0033_movie_budget_v2"
down_revision = "0032_pr_ho_expense"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ADD VALUE cannot run in the same transaction that later uses it →
    # autocommit block (same pattern as 0032).
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE moviebudgetsectiontype ADD VALUE IF NOT EXISTS 'DETAIL'")
        op.execute("ALTER TYPE moviebudgetsectiontype ADD VALUE IF NOT EXISTS 'LOCATION_BLOCK'")
        op.execute("ALTER TYPE moviebudgetsectiontype ADD VALUE IF NOT EXISTS 'ARTIST_BREAKDOWN'")

    op.add_column("movie_budget_rows", sa.Column("head_of_expense", sa.String(120), nullable=True))
    op.add_column("movie_budget_rows", sa.Column("sub_head_of_expense", sa.String(160), nullable=True))
    op.add_column("movie_budget_sections", sa.Column("taxonomy_head", sa.String(120), nullable=True))
    op.add_column("movie_budget_sections", sa.Column("tab_label", sa.String(100), nullable=True))
    op.add_column(
        "movie_budget_sections",
        sa.Column("seed_version", sa.Integer(), nullable=False, server_default="1"),
    )

    # Approved structure reset — rows cascade via FK ondelete=CASCADE.
    op.execute("DELETE FROM movie_budget_sections")

    # Head rename: Key Talent → Main Talent on every string column holding it.
    for table in ("entries", "budget_lines", "total_movie_budget_lines"):
        op.execute(
            f"UPDATE {table} SET head_of_expense = 'Main Talent' "
            f"WHERE head_of_expense = 'Key Talent'"
        )

    # Re-key projects.custom_taxonomy: subheads/"Key Talent" → "Main Talent"
    # plus any head_phases / head_groups / heads entries with the old name.
    conn = op.get_bind()
    rows = conn.execute(
        sa.text("SELECT id, custom_taxonomy FROM projects WHERE custom_taxonomy IS NOT NULL")
    ).fetchall()
    for pid, tax in rows:
        if not tax:
            continue
        changed = False
        for key in ("subheads", "head_phases", "head_groups"):
            mapping = tax.get(key)
            if isinstance(mapping, dict) and "Key Talent" in mapping:
                mapping["Main Talent"] = mapping.pop("Key Talent")
                changed = True
        heads = tax.get("heads")
        if isinstance(heads, list) and "Key Talent" in heads:
            tax["heads"] = ["Main Talent" if h == "Key Talent" else h for h in heads]
            changed = True
        if changed:
            conn.execute(
                sa.text("UPDATE projects SET custom_taxonomy = :tax WHERE id = :pid"),
                {"tax": json.dumps(tax), "pid": pid},
            )


def downgrade() -> None:
    # Postgres can't drop enum values — DETAIL/LOCATION_BLOCK/ARTIST_BREAKDOWN stay.
    op.drop_column("movie_budget_sections", "seed_version")
    op.drop_column("movie_budget_sections", "tab_label")
    op.drop_column("movie_budget_sections", "taxonomy_head")
    op.drop_column("movie_budget_rows", "sub_head_of_expense")
    op.drop_column("movie_budget_rows", "head_of_expense")
    for table in ("entries", "budget_lines", "total_movie_budget_lines"):
        op.execute(
            f"UPDATE {table} SET head_of_expense = 'Key Talent' "
            f"WHERE head_of_expense = 'Main Talent'"
        )
