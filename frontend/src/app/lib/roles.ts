/**
 * Role-set constants used by the Shoot Schedules / Estimated Budget / Daily
 * Sheets surfaces. These mirror the backend's `require_roles(...)` gates in
 * `backend/app/routers/daily_budget.py` — when the permission matrix changes
 * there, update here too (and vice-versa).
 *
 * Keep the role strings in sync with `app.models.user.Role` enum values
 * (lowercase strings).
 */

/** Create / rename / delete schedules and edit shoot days. */
export const SCHEDULE_EDIT_ROLES: ReadonlySet<string> = new Set([
  "admin", "producer", "accounts_team", "accountant",
]);

/** Edit Estimated Budget rows. Cashier joins per spec §14. */
export const ESTIMATED_EDIT_ROLES: ReadonlySet<string> = new Set([
  "admin", "producer", "accounts_team",
  "accountant",
]);

/** Edit Daily Budget Sheet rows + Day Details. */
export const SHEET_EDIT_ROLES: ReadonlySet<string> = new Set([
  "admin", "producer", "accounts_team",
  "accountant",
]);

/** Override locked / submitted daily rows with a recorded reason. */
export const CORRECTION_ROLES: ReadonlySet<string> = new Set([
  "admin", "producer", "accountant",
]);
