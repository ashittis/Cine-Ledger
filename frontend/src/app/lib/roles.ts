/**
 * Role-set constants used by the Shoot Schedules / Estimated Budget / Daily
 * Sheets surfaces. These mirror the backend's `require_roles(...)` gates in
 * `backend/app/routers/daily_budget.py` — when the permission matrix changes
 * there, update here too (and vice-versa).
 *
 * Keep the role strings in sync with `app.models.user.Role` enum values
 * (lowercase strings).
 */

/** Create / rename / delete schedules and edit shoot days. Producer is
 * read-only (no daily-budget routes exist for that role). */
export const SCHEDULE_EDIT_ROLES: ReadonlySet<string> = new Set([
  "admin", "accounts_team", "accountant",
]);

/** Edit Estimated Budget rows. */
export const ESTIMATED_EDIT_ROLES: ReadonlySet<string> = new Set([
  "admin", "accounts_team", "accountant",
]);

/** Edit Daily Budget Sheet rows + Day Details. */
export const SHEET_EDIT_ROLES: ReadonlySet<string> = new Set([
  "admin", "accounts_team", "accountant",
]);

/** Override locked / submitted daily rows with a recorded reason. */
export const CORRECTION_ROLES: ReadonlySet<string> = new Set([
  "admin", "accounts_team", "accountant",
]);
