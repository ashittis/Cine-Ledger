# Cine Ledger — Backend API Reference

> Base URL: `http://localhost:8000/api/v1`  
> All endpoints return JSON unless noted (file downloads, SSE, HTML).  
> All protected endpoints require: `Authorization: Bearer <token>`

---

## Table of Contents

1. [Auth](#1-auth)
2. [Users](#2-users)
3. [Projects](#3-projects)
4. [Entries](#4-entries)
5. [Documents](#5-documents)
6. [Notifications](#6-notifications)
7. [Budget Lines (Vendors)](#7-budget-lines-vendors)
8. [Budget Templates](#8-budget-templates)
9. [Movie Budget Workbook](#9-movie-budget-workbook)
10. [Movie Budget Templates](#10-movie-budget-templates)
11. [Total Movie Budget (TMB)](#11-total-movie-budget-tmb)
12. [Daily Budget / Shoot Schedules](#12-daily-budget--shoot-schedules)
13. [Estimated Budget Templates](#13-estimated-budget-templates)
14. [Payment Requisitions (PR)](#14-payment-requisitions-pr)
15. [Payment Batches](#15-payment-batches)
16. [Fund Ledger](#16-fund-ledger)
17. [Inventory](#17-inventory)
18. [Sheets (Excel / Daily Sheets)](#18-sheets-excel--daily-sheets)
19. [Search](#19-search)
20. [Realtime (SSE)](#20-realtime-sse)
21. [Roles & Authorization](#21-roles--authorization)
22. [Common Patterns](#22-common-patterns)

---

## 1. Auth

### `POST /auth/login`
**Public** — Authenticate and receive JWT.

**Request body**
```json
{ "email": "user@example.com", "password": "string" }
```

**Response**
```json
{
  "access_token": "eyJ...",
  "token_type": "bearer",
  "user": {
    "id": "uuid",
    "name": "string",
    "email": "string",
    "role": "admin|producer|accountant|...",
    "is_active": true,
    "invite_status": "accepted|pending",
    "created_at": "2024-01-01T00:00:00Z",
    "project_ids": ["uuid"]
  }
}
```

---

### `GET /auth/me`
**Auth required** — Current user profile.

**Response**: same `UserOut` object as above.

---

### `POST /auth/change-password`
**Auth required**

**Request body**
```json
{ "current_password": "string", "new_password": "string" }
```

**Response**: `{ "message": "Password updated" }`

---

### `GET /auth/accept-invite?token=<invite_token>`
**Public** — Accept invitation link (returns HTML confirmation page).

---

### `GET /auth/decline-invite?token=<invite_token>`
**Public** — Decline invitation link (returns HTML confirmation page).

---

## 2. Users

All routes require **ADMIN** role.

### `GET /users`
List all non-deleted users.

**Response**: `UserOut[]`

---

### `POST /users/invite`
Invite a new user. Sends email with temporary credentials.

**Request body**
```json
{
  "name": "string",
  "email": "user@example.com",
  "role": "accountant",
  "project_ids": ["uuid"]
}
```

**Response**: `UserOut`

---

### `PATCH /users/{user_id}`
Update user details or project assignments.

**Request body** (all optional)
```json
{
  "name": "string",
  "role": "accountant",
  "is_active": true,
  "project_ids": ["uuid"]
}
```

**Response**: `UserOut`

---

### `DELETE /users/{user_id}`
Soft-delete user (preserves audit trail).

**Response**: `{ "message": "User deleted" }`

---

## 3. Projects

### `GET /projects`
List all accessible projects with budget/cash stats.

**Visibility**:  
- `admin`, `producer`, `accounts_team`, `audit`, `finance_controller`, `ceo`, `executive_producer` → all projects  
- `accountant` → assigned projects only

**Response**: `ProjectOut[]`

```json
[{
  "id": "uuid",
  "name": "string",
  "code": "string",
  "regulation_number": 1,
  "budget_total": "1000000.00",
  "production_house_name": "string",
  "accountant_email": "string",
  "is_active": true,
  "created_at": "...",
  "stats": {
    "total_entries": 0,
    "total_spent": "0.00",
    "total_released": "0.00",
    "released_today": "0.00"
  }
}]
```

---

### `POST /projects`
**Role: ADMIN**. Create a new project.

**Request body**
```json
{
  "name": "string",
  "code": "PROJ01",
  "regulation_number": 1,
  "budget_total": "1000000.00",
  "production_house_name": "string",
  "accountant_email": "string"
}
```

**Response**: `ProjectOut`

---

### `GET /projects/{project_id}`
Get project details with stats. Access validated per role.

**Response**: `ProjectOut`

---

### `PATCH /projects/{project_id}`
**Role: ADMIN**. Update project. Changing header fields triggers Excel sheet regeneration.

**Request body** (all optional)
```json
{
  "name": "string",
  "code": "string",
  "budget_total": "0.00",
  "production_house_name": "string",
  "accountant_email": "string",
  "is_active": true
}
```

**Response**: `ProjectOut`

---

### `PUT /projects/{project_id}/extra-columns`
**Role: ACCOUNTANT, ACCOUNTS_TEAM, ADMIN**. Replace user-defined extra columns.

**Request body**
```json
{
  "extra_columns": [
    {
      "key": "col_key",
      "label": "Display Label",
      "target": "entries",
      "kind": "text|number|formula",
      "formula": "optional_formula"
    }
  ]
}
```

**Response**: `ProjectOut`

---

### `GET /projects/{project_id}/custom-taxonomy`
Get project's custom Head/Sub-Head taxonomy.

**Response**
```json
{
  "heads": ["Head A", "Head B"],
  "subheads": { "Head A": ["Sub 1", "Sub 2"] },
  "head_phases": { "Head A": "pre-production" }
}
```

---

### `PUT /projects/{project_id}/custom-taxonomy`
Replace custom taxonomy. Header: `X-Client-Id` (optional, for SSE dedup).

**Request body**
```json
{
  "heads": ["Head A"],
  "subheads": { "Head A": ["Sub 1"] },
  "head_phases": { "Head A": "production" }
}
```

**Response**: same shape as GET above.

---

### `GET /projects/{project_id}/locations`
Get project shoot locations.

**Response**
```json
[{
  "name": "string",
  "shoot_days": 5,
  "light_days": 2,
  "travel_days": 1,
  "break_days": 0
}]
```

---

### `PUT /projects/{project_id}/locations`
Replace project location list. Header: `X-Client-Id` (optional).

**Request body**
```json
{
  "locations": [
    { "name": "string", "shoot_days": 5, "light_days": 2, "travel_days": 1, "break_days": 0 }
  ]
}
```

**Response**: same shape as GET above.

---

## 4. Entries

### `GET /entries`
**Role: ACCOUNTS_TEAM, PRODUCER, ADMIN** — All entries across projects with pagination.

**Query params**

| Param | Type | Default | Description |
|---|---|---|---|
| `status` | `string[]` | — | Filter by status(es) |
| `project_id` | `string` | — | Filter by project |
| `date_from` | `date` | — | Entry date from |
| `date_to` | `date` | — | Entry date to |
| `released_date_from` | `date` | — | Filter by `released_at` |
| `page` | `int` | `1` | |
| `limit` | `int` | `50` | Max `500` |

**Response**
```json
{
  "entries": [ EntryOut ],
  "total": 100,
  "page": 1,
  "pages": 2,
  "total_amount": "50000.00",
  "total_gst": "2500.00",
  "total_net_payable": "52500.00"
}
```

---

### `GET /entries/stats`
**Role: ACCOUNTS_TEAM, PRODUCER, ADMIN**

**Query params**: `project_id` (optional)

**Response**
```json
{
  "by_status": [{ "status": "PENDING", "count": 5, "total": "10000.00" }],
  "by_category": [{ "category": "...", "count": 3, "total": "5000.00" }]
}
```

---

### `GET /projects/{project_id}/entries`
List entries for a project. Cashiers see only their own entries.

**Query params**

| Param | Type | Default | Description |
|---|---|---|---|
| `status` | `string[]` | — | Filter by status(es) |
| `ids` | `string[]` | — | Filter by specific entry IDs |
| `date_from` | `date` | — | |
| `date_to` | `date` | — | |
| `category` | `string` | — | |
| `head` | `string` | — | Head of expense |
| `sub_head` | `string` | — | Sub-head of expense |
| `budget_line_id` | `string` | — | |
| `unstamped` | `bool` | `false` | Entries not yet in any PR |
| `page` | `int` | `1` | |
| `limit` | `int` | `100` | |

**Response**: `EntryListResponse` (same shape as `GET /entries`)

---

### `GET /projects/{project_id}/entry-dates`
List unique entry dates with counts and totals.

**Response**
```json
[{ "date": "2024-01-01", "count": 5, "total": "25000.00" }]
```

---

### `GET /entries/{entry_id}`
Full entry detail with documents and audit log.

**Response**: `EntryOut`

```json
{
  "id": "uuid",
  "project_id": "uuid",
  "entry_number": "ENT-001",
  "entry_date": "2024-01-01",
  "vendor_name": "string",
  "category": "string",
  "head_of_expense": "string",
  "sub_head_of_expense": "string",
  "description": "string",
  "amount": "1000.00",
  "gst_amount": "180.00",
  "tds_amount": "100.00",
  "net_payable": "1080.00",
  "payment_mode": "cash|cheque|neft|upi|rtgs",
  "status": "PENDING|UNDER_REVIEW|APPROVED|FLAGGED|PAYMENT_RELEASED",
  "pr_id": "uuid",
  "budget_line_id": "uuid",
  "created_by": "uuid",
  "created_at": "...",
  "contact_info": {},
  "bank_details": {},
  "tax_ids": {},
  "extra_fields": {},
  "documents": [ DocumentOut ],
  "audit_log": [ AuditLogOut ]
}
```

---

### `POST /projects/{project_id}/entries`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Create entry. Triggers Excel sheet generation.

Header: `X-Client-Id` (optional)

**Request body** (see full `EntryCreate` schema — all key fields)
```json
{
  "entry_date": "2024-01-01",
  "vendor_name": "string",
  "category": "string",
  "head_of_expense": "string",
  "sub_head_of_expense": "string",
  "description": "string",
  "amount": "1000.00",
  "gst_percent": "18",
  "tds_percent": "10",
  "payment_mode": "cash",
  "budget_line_id": "uuid",
  "contact_info": {},
  "bank_details": {},
  "tax_ids": {},
  "extra_fields": {}
}
```

**Response**: `EntryOut`

---

### `PATCH /entries/{entry_id}`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Update entry. Checks PR lock and permissions.

Header: `X-Client-Id` (optional)

**Request body**: all `EntryCreate` fields are optional here.

**Response**: `EntryOut`

---

### `DELETE /entries/{entry_id}`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Soft-delete. Only creator or accountant; only in deletable states.

Header: `X-Client-Id` (optional)

**Response**: `{ "message": "Entry deleted" }`

---

### `POST /entries/{entry_id}/submit`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Submit for review.

Header: `X-Client-Id` (optional)

**Response**: `EntryOut`

---

### `POST /entries/{entry_id}/approve`
**Role: ACCOUNTS_TEAM**. Approve entry.

Header: `X-Client-Id` (optional)

**Response**: `EntryOut`

---

### `POST /entries/{entry_id}/flag`
**Role: ACCOUNTS_TEAM**. Flag entry with a note.

Header: `X-Client-Id` (optional)

**Request body**: `{ "note": "Reason for flag" }`

**Response**: `EntryOut`

---

### `POST /entries/{entry_id}/release-payment`
**Role: ACCOUNTS_TEAM**. Release payment for entry.

Header: `X-Client-Id` (optional)

**Response**: `EntryOut`

---

### Entry Status Flow

```
DRAFT → PENDING → UNDER_REVIEW → APPROVED → PAYMENT_RELEASED
                              ↘ FLAGGED → (back to PENDING)
```

---

## 5. Documents

### `POST /entries/{entry_id}/documents`
Upload a document to an entry. Replace semantics apply per `doc_type`.

**Form data** (multipart)

| Field | Type | Required |
|---|---|---|
| `file` | file | yes |
| `doc_type` | `other\|bill_copy\|aadhar_gst_copy\|agreement_copy` | no (default `other`) |

Max size: 10 MB. Accepted: images, PDF, Word.

Header: `X-Client-Id` (optional)

**Response**: `{ "id": "uuid", "file_name": "string", "size_bytes": 12345, "doc_type": "bill_copy" }`

---

### `POST /budget-lines/{line_id}/documents`
Upload a document to a budget line (vendor). Same form data and response as above.

---

### `GET /documents/{doc_id}/url`
Get a signed URL to view or download the document.

**Query params**: `download` (bool, default `false`)

**Response**: `{ "url": "https://...", "mime_type": "image/jpeg", "file_name": "file.jpg" }`

---

### `GET /documents/{doc_id}/raw?token=<signed_token>`
**No auth header needed** — stream the file using a short-lived signed token.

**Query params**: `token` (required), `download` (optional bool)

**Response**: Binary file stream.

---

### `DELETE /documents/{doc_id}`
Delete document. Validated by creator/accountant role.

Header: `X-Client-Id` (optional)

**Response**: `{ "message": "Document deleted" }`

---

## 6. Notifications

### `GET /notifications`
Last 50 notifications for current user, newest first.

**Response**: `NotificationOut[]`

```json
[{
  "id": "uuid",
  "message": "string",
  "is_read": false,
  "created_at": "...",
  "link": "/projects/uuid/entries/uuid"
}]
```

---

### `GET /notifications/unread-count`
**Response**: `{ "count": 5 }`

---

### `PATCH /notifications/{notification_id}/read`
Mark single notification as read.

**Response**: `{ "message": "Marked as read" }`

---

### `PATCH /notifications/read-all`
Mark all notifications as read.

**Response**: `{ "message": "All notifications marked as read" }`

---

## 7. Budget Lines (Vendors)

### `GET /expense-taxonomy`
**Any role** — Static canonical expense taxonomy (no project dependency).

**Response**
```json
{
  "groups": ["Group A"],
  "group_to_heads": { "Group A": ["Head 1"] },
  "head_to_group": { "Head 1": "Group A" },
  "heads": ["Head 1"],
  "subheads": { "Head 1": ["Sub 1", "Sub 2"] }
}
```

---

### `GET /projects/{project_id}/budget-lines`
List all budget lines (vendors) for a project.

**Response**: `BudgetLineOut[]`

```json
[{
  "id": "uuid",
  "code": "BL-001",
  "project_id": "uuid",
  "head_of_expense": "string",
  "sub_head_of_expense": "string",
  "particular_name": "string",
  "location": "string",
  "vendor_name": "string",
  "kind": "string",
  "budgeted_amount": "50000.00",
  "advance_approved": "0.00",
  "notes": "string",
  "contact_info": {},
  "bank_details": {},
  "tax_ids": {},
  "documents": [],
  "spent": "0.00",
  "balance": "50000.00"
}]
```

---

### `GET /projects/{project_id}/budget-lines.xlsx`
Download budget lines as Excel file.

**Response**: FileResponse (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`)

---

### `GET /projects/{project_id}/budget-summary`
Budget summary rolled up by head and sub-head.

**Response**: `BudgetSummaryOut` (allocations and actual spend per head/sub-head)

---

### `POST /projects/{project_id}/budget-lines`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Create a single budget line.

Header: `X-Client-Id` (optional)

**Request body**
```json
{
  "head_of_expense": "string",
  "sub_head_of_expense": "string",
  "particular_name": "string",
  "location": "string",
  "vendor_name": "string",
  "kind": "string",
  "code": "BL-001",
  "budgeted_amount": "50000.00",
  "advance_approved": "0.00",
  "notes": "string",
  "contact_info": {},
  "bank_details": {},
  "tax_ids": {}
}
```

**Response**: `BudgetLineOut`

---

### `POST /projects/{project_id}/budget-lines/bulk`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Create multiple budget lines atomically.

Header: `X-Client-Id` (optional)

**Request body**: `{ "lines": [ BudgetLineCreate, ... ] }`

**Response**: `BudgetLineOut[]`

---

### `POST /projects/{project_id}/budget-lines/import`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Import budget lines from Excel.

**Form data**: `file` (Excel upload)

**Response**: `{ "imported_count": 10, ... }`

---

### `PATCH /budget-lines/{line_id}`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Update a budget line.

Header: `X-Client-Id` (optional)

**Request body**: all `BudgetLineCreate` fields are optional.

**Response**: `BudgetLineOut`

---

### `DELETE /budget-lines/{line_id}`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Soft-delete budget line.

Header: `X-Client-Id` (optional)

**Response**: `{ "message": "Budget line deleted" }`

---

## 8. Budget Templates

### `GET /budget-templates`
**Any role** — List available budget templates.

**Response**: `BudgetTemplateSummary[]`

---

### `GET /budget-templates/{template_id}`
**Any role** — Get template details.

**Response**: `BudgetTemplateOut`

---

### `POST /projects/{project_id}/seed-from-template`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Expand template into budget lines.

> Fails if project already has lines.

**Request body**: `{ "template_id": "uuid" }`

**Response**: `SeedResult`

---

## 9. Movie Budget Workbook

### `GET /projects/{project_id}/movie-budget`
Get full workbook grouped by tab. Seeds on first access.

**Query params**: `include_hidden` (bool, default `false`)

**Response**: `MovieBudgetWorkbookOut`

```json
{
  "project_id": "uuid",
  "tabs": [
    {
      "key": "tab_key",
      "label": "Tab Label",
      "sections": [ MovieBudgetSectionOut ]
    }
  ]
}
```

---

### `GET /projects/{project_id}/movie-budget/sections/{section_id}`
Get a single section with all rows.

**Response**: `MovieBudgetSectionOut`

---

### `POST /projects/{project_id}/movie-budget/sections/{section_id}/bulk-save`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Bulk-save rows in a section.

**Request body**: `{ "rows": [ { ...rowData } ] }`

**Response**: `MovieBudgetSectionOut`

---

### `POST /projects/{project_id}/movie-budget/sections`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Create a custom section.

**Request body**
```json
{
  "tab_key": "string",
  "display_name": "string",
  "section_title": "string"
}
```

**Response**: `MovieBudgetSectionOut`

---

### `PATCH /projects/{project_id}/movie-budget/sections/{section_id}`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Update section metadata.

**Request body** (optional)
```json
{ "display_name": "string", "is_hidden": false }
```

**Response**: `MovieBudgetSectionOut`

---

### `PATCH /projects/{project_id}/movie-budget/sections/reorder`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Reorder sections.

**Request body**: `{ "section_orders": [ { "section_id": "uuid", "order": 1 } ] }`

**Response**: `{ "message": "Sections reordered" }`

---

### `DELETE /projects/{project_id}/movie-budget/sections/{section_id}`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Delete custom section.

**Response**: `204 No Content`

---

### `PATCH /projects/{project_id}/movie-budget/rows/reorder`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Reorder rows within a section.

**Request body**: `{ "row_orders": [ { "row_id": "uuid", "order": 1 } ] }`

**Response**: `{ "message": "Rows reordered" }`

---

### `DELETE /projects/{project_id}/movie-budget/rows/{row_id}`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Soft-delete row.

**Response**: `204 No Content`

---

### `POST /projects/{project_id}/movie-budget/rows/{row_id}/duplicate`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Duplicate a row.

**Response**: `MovieBudgetSectionOut` (containing the duplicated row)

---

### `GET /projects/{project_id}/movie-budget.xlsx`
Export workbook as Excel file.

**Response**: FileResponse (Excel)

---

### `POST /projects/{project_id}/movie-budget/upload-from-xlsx`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Import workbook from Excel.

**Form data**: `file` (Excel upload)

**Response**: `{ "message": "..." }`

---

## 10. Movie Budget Templates

### `GET /movie-budget-templates`
**Any role** — List templates.

**Response**: `TemplateListItem[]`

---

### `GET /movie-budget-templates/{template_id}`
**Any role** — Get template details.

**Response**: `TemplateOut`

---

### `POST /movie-budget-templates`
**Role: ADMIN, PRODUCER**. Capture a section or workbook as a template.

**Request body**
```json
{
  "name": "string",
  "description": "string",
  "source_section_id": "uuid"
}
```

OR (mutually exclusive with `source_section_id`)
```json
{
  "name": "string",
  "description": "string",
  "project_id": "uuid"
}
```

**Response**: `TemplateOut`

---

### `PATCH /movie-budget-templates/{template_id}`
**Role: ADMIN, PRODUCER**. Update template metadata.

**Request body**: `{ "name": "string", "description": "string" }`

**Response**: `TemplateOut`

---

### `DELETE /movie-budget-templates/{template_id}`
**Role: ADMIN, PRODUCER**. Delete template.

**Response**: `204 No Content`

---

### `POST /projects/{project_id}/movie-budget/apply-template`
**Role: ACCOUNTANT, PRODUCER, ADMIN**. Apply a template into the project workbook.

**Request body**
```json
{
  "template_id": "uuid",
  "target_section_id": "uuid"
}
```

**Response**: `MovieBudgetSectionOut` or full workbook (depending on scope)

---

## 11. Total Movie Budget (TMB)

### `GET /projects/{project_id}/total-movie-budget`
List all TMB lines with computed paid amounts.

**Response**: `TotalMovieBudgetLineOut[]`

```json
[{
  "id": "uuid",
  "head_of_expense": "string",
  "sub_head_of_expense": "string",
  "description": "string",
  "vendor_party": "string",
  "budgeted_amount": "100000.00",
  "paid": "25000.00",
  "balance": "75000.00"
}]
```

---

### `GET /projects/{project_id}/total-movie-budget/summary`
Rollup summary by head and sub-head.

**Response**: `TotalMovieBudgetSummaryOut`

---

### `POST /projects/{project_id}/total-movie-budget`
**Role: ACCOUNTANT, ACCOUNTS_TEAM, ADMIN**. Create a TMB line.

**Request body**
```json
{
  "head_of_expense": "string",
  "sub_head_of_expense": "string",
  "description": "string",
  "vendor_party": "string",
  "budgeted_amount": "100000.00"
}
```

**Response**: `TotalMovieBudgetLineOut`

---

### `POST /projects/{project_id}/total-movie-budget/bulk`
**Role: ACCOUNTANT, ACCOUNTS_TEAM, ADMIN**. Bulk create TMB lines.

**Request body**: `{ "lines": [ TotalMovieBudgetLineCreate, ... ] }`

**Response**: `TotalMovieBudgetLineOut[]`

---

### `PATCH /total-movie-budget/{line_id}`
**Role: ACCOUNTANT, ACCOUNTS_TEAM, ADMIN**. Update a TMB line.

**Request body** (optional): `description`, `vendor_party`, `budgeted_amount`

**Response**: `TotalMovieBudgetLineOut`

---

### `DELETE /total-movie-budget/{line_id}`
**Role: ACCOUNTANT, ACCOUNTS_TEAM, ADMIN**. Soft-delete TMB line.

**Response**: `{ "message": "..." }`

---

## 12. Daily Budget / Shoot Schedules

### `GET /projects/{project_id}/shoot-schedules`
List schedules. Seeds a default if none exist.

**Response**: `ShootScheduleOut[]`

---

### `POST /projects/{project_id}/shoot-schedules`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Create schedule.

**Request body**: `{ "name": "string" }`

**Response**: `ShootScheduleOut`

---

### `GET /projects/{project_id}/shoot-schedules/{schedule_id}`
Get schedule with all shoot days.

**Response**: `ShootScheduleDetailOut`

---

### `PATCH /projects/{project_id}/shoot-schedules/{schedule_id}`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Rename schedule.

**Request body**: `{ "name": "string" }`

**Response**: `ShootScheduleOut`

---

### `DELETE /projects/{project_id}/shoot-schedules/{schedule_id}`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Soft-delete.

**Response**: `{ "message": "..." }`

---

### `POST /projects/{project_id}/shoot-schedules/{schedule_id}/days/bulk-save`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Bulk save shoot days.

**Request body**: `{ "days": [ ShootDayData ] }`

**Response**: `ShootScheduleDetailOut`

---

### `POST /projects/{project_id}/shoot-schedules/{schedule_id}/days/add-multiple`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Add a date range.

**Request body**
```json
{
  "start_date": "2024-01-01",
  "end_date": "2024-01-10",
  "shoot_type": "shoot|light|travel|break"
}
```

**Response**: `ShootScheduleDetailOut`

---

### `DELETE /projects/{project_id}/shoot-schedules/{schedule_id}/days/{day_id}`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Soft-delete shoot day.

**Response**: `{ "message": "..." }`

---

### `PATCH /projects/{project_id}/shoot-schedules/{schedule_id}/days/{day_id}/lock`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Lock/unlock day.

**Request body**: `{ "is_locked": true }`

**Response**: `ShootDayOut`

---

### `GET /projects/{project_id}/shoot-schedules/{schedule_id}/daily-budget/{day_id}`
Get the daily budget sheet for a day. Seeds if not exists.

**Response**: `DailyBudgetSheetOut`

---

### `POST /projects/{project_id}/shoot-schedules/{schedule_id}/daily-budget/{day_id}/bulk-save`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Bulk save sheet rows.

**Request body**: `{ "sections": [ SheetSectionData ] }`

**Response**: `DailyBudgetSheetOut`

---

### `POST /projects/{project_id}/shoot-schedules/{schedule_id}/daily-budget/{day_id}/rows`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Add a custom row.

**Request body**: Row creation data.

**Response**: `DailyBudgetSheetOut`

---

### `DELETE /projects/{project_id}/shoot-schedules/{schedule_id}/daily-budget/{day_id}/rows/{row_id}`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Soft-delete row.

**Response**: `{ "message": "..." }`

---

### `PATCH /projects/{project_id}/shoot-schedules/{schedule_id}/daily-budget/{day_id}/submit`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Submit sheet for review.

**Request body**: `{ "notes": "string" }` (optional)

**Response**: `DailyBudgetSheetOut`

---

### `GET /projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget`
Get estimated budget for a schedule.

**Response**: `EstimatedBudgetOut`

---

### `POST /projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/bulk-save`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Bulk save estimated rows.

**Request body**: `{ "rows": [ EstimatedRowData ] }`

**Response**: `EstimatedBudgetOut`

---

### `DELETE /projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/rows/{row_id}`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Soft-delete estimated row.

**Response**: `{ "message": "..." }`

---

### `PATCH /projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/rows/{row_id}/visibility`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Toggle row visibility.

**Request body**: `{ "is_hidden": true }`

**Response**: `EstimatedBudgetOut`

---

### `GET /projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget`
Get estimated budget for a schedule.

**Response**: `EstimatedBudgetOut`

---

### `POST /projects/{project_id}/shoot-schedules/{schedule_id}/allocate-budget`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Distribute budget across days.

**Request body**
```json
{
  "budget_head": "string",
  "total_amount": "100000.00",
  "allocation_type": "equal|proportional|custom",
  "allocations": { "day_id": "10000.00" }
}
```

**Response**: `{ "allocated_days": 10, "total_allocated": "100000.00" }`

---

### `GET /projects/{project_id}/daily-budget.xlsx`
Export all daily budget sheets for a project as Excel.

**Response**: FileResponse (Excel)

---

## 13. Estimated Budget Templates

### `GET /estimated-budget-templates`
**Any role** — List system templates + user's own.

**Response**: `EstimatedTemplateListItem[]`

---

### `GET /estimated-budget-templates/{template_id}`
**Any role** — Get template details (access controlled).

**Response**: `EstimatedTemplateOut`

---

### `POST /estimated-budget-templates`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Capture schedule as template.

**Request body**
```json
{
  "template_name": "string",
  "description": "string",
  "source_schedule_id": "uuid"
}
```

**Response**: `EstimatedTemplateOut`

---

### `PATCH /estimated-budget-templates/{template_id}`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Update metadata (owner or admin only).

**Request body**: `{ "template_name": "string", "description": "string" }`

**Response**: `EstimatedTemplateOut`

---

### `DELETE /estimated-budget-templates/{template_id}`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Delete (owner or admin only).

**Response**: `204 No Content`

---

### `POST /projects/{project_id}/shoot-schedules/{schedule_id}/estimated-budget/apply-template`
**Role: ADMIN, PRODUCER, ACCOUNTS_TEAM, ACCOUNTANT**. Apply template to schedule.

Header: `X-Client-Id` (optional)

**Request body**
```json
{
  "template_id": "uuid",
  "mode": "replace|merge"
}
```

**Response**: `EstimatedBudgetOut`

---

## 14. Payment Requisitions (PR)

### `GET /projects/{project_id}/payment-requisitions`
List PRs for project.

**Query params**: `status` (PRStatus, optional), `page` (default 1), `limit` (default 50)

**Response**: `PaymentRequisitionListItem[]`

---

### `GET /projects/{project_id}/payment-requisitions/{pr_id}`
Get full PR details with line items, approval steps, and documents.

**Response**: `PaymentRequisitionOut`

```json
{
  "id": "uuid",
  "pr_number": 1,
  "project_id": "uuid",
  "status": "DRAFT|IN_APPROVAL|APPROVED|PAID|RECALLED",
  "title": "string",
  "note": "string",
  "created_by": "uuid",
  "created_at": "...",
  "line_items": [ EntryOut ],
  "approval_steps": [
    {
      "role": "audit",
      "status": "pending|approved|returned",
      "approved_by": "uuid",
      "approved_at": "...",
      "note": "string"
    }
  ],
  "total_amount": "50000.00"
}
```

---

### `POST /projects/{project_id}/payment-requisitions`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Create PR and raise into approval chain.

Header: `X-Client-Id` (optional)

**Request body**
```json
{
  "line_item_ids": ["uuid"],
  "approver_roles": ["audit", "finance_controller", "ceo"]
}
```

**Response**: `PaymentRequisitionOut`

---

### `PATCH /projects/{project_id}/payment-requisitions/{pr_id}`
**Role: ACCOUNTANT** (own PR in DRAFT only). Update draft PR.

**Request body** (optional): `title`, `note`, `line_item_ids`

**Response**: `PaymentRequisitionOut`

---

### `POST /projects/{project_id}/payment-requisitions/{pr_id}/raise`
**Role: ACCOUNTANT (preparer), ACCOUNTS_TEAM**. Raise DRAFT into approval chain.

Header: `X-Client-Id` (optional)

**Request body**: `{ "approver_roles": ["audit", "finance_controller"] }`

**Response**: `PaymentRequisitionOut`

---

### `POST /projects/{project_id}/payment-requisitions/{pr_id}/approve`
**Role: Current step approver** (AUDIT, FINANCE_CONTROLLER, CEO). Approve at current step.

Header: `X-Client-Id` (optional)

**Request body**: `{ "note": "string" }` (optional)

**Response**: `PaymentRequisitionOut`

---

### `POST /projects/{project_id}/payment-requisitions/{pr_id}/return`
**Role: AUDIT, FINANCE_CONTROLLER, CEO** (current step). Return PR to preparer.

Header: `X-Client-Id` (optional)

**Request body**: `{ "note": "string" }` (optional)

**Response**: `PaymentRequisitionOut`

---

### `POST /projects/{project_id}/payment-requisitions/{pr_id}/recall`
**Role: ACCOUNTANT (preparer), ACCOUNTS_TEAM, ADMIN**. Recall PR back to DRAFT.

Header: `X-Client-Id` (optional)

**Request body**: `{ "note": "string" }` (optional)

**Response**: `PaymentRequisitionOut`

---

### `POST /projects/{project_id}/payment-requisitions/{pr_id}/mark-paid`
**Role: ACCOUNTS_TEAM, ADMIN**. Mark as PAID. Sets all line items to PAYMENT_RELEASED.

Header: `X-Client-Id` (optional)

**Request body**
```json
{
  "paid_amount": "50000.00",
  "payment_ref": "string",
  "note": "string"
}
```

**Response**: `PaymentRequisitionOut`

---

### `GET /projects/{project_id}/payment-requisitions/{pr_id}/download`
Download PR report as PDF/Excel.

**Response**: FileResponse

---

### `POST /projects/{project_id}/payment-requisitions/stamp`
**Role: ACCOUNTANT, ACCOUNTS_TEAM**. Bundle entries into a PR (stamp flow).

Header: `X-Client-Id` (optional)

**Request body**
```json
{
  "entry_ids": ["uuid"],
  "approver_roles": ["audit"]
}
```

**Response**: `{ "payment_req_no": 1, "stamped_count": 5 }`

---

## 15. Payment Batches

### `GET /projects/{project_id}/payment-batches`
List payment batches for project.

**Response**: `PaymentBatchOut[]`

---

### `POST /projects/{project_id}/payment-batches`
**Role: ACCOUNTS_TEAM, ADMIN**. Create batch with approved entries.

**Request body**
```json
{
  "entry_ids": ["uuid"],
  "note": "string"
}
```

**Response**: `PaymentBatchOut`

---

### `PATCH /payment-batches/{batch_id}`
**Role: ACCOUNTS_TEAM, ADMIN**. Update batch note and members.

**Request body** (optional): `note`, `entry_ids`

**Response**: `PaymentBatchOut`

---

### `POST /payment-batches/{batch_id}/release`
**Role: ACCOUNTS_TEAM, ADMIN**. Release batch — sets all entries to PAYMENT_RELEASED.

**Response**: `PaymentBatchOut`

---

### `DELETE /payment-batches/{batch_id}`
**Role: ACCOUNTS_TEAM, ADMIN**. Soft-delete batch.

**Response**: `{ "message": "Payment batch deleted" }`

---

## 16. Fund Ledger

### `GET /projects/{project_id}/cashiers`
List active cashiers (accountants) assigned to the project.

**Response**: `[{ "id": "uuid", "name": "string" }]`

---

### `POST /projects/{project_id}/fund-releases`
**Role: ACCOUNTS_TEAM, ADMIN**. Record cash release to a cashier.

Header: `X-Client-Id` (optional)

**Request body**
```json
{
  "cashier_id": "uuid",
  "amount": "10000.00",
  "mode": "release|return",
  "reference_no": "string",
  "note": "string",
  "fund_request_id": "uuid",
  "release_date": "2024-01-01"
}
```

**Response**: `FundReleaseOut`

---

### `GET /projects/{project_id}/cash-ledger`
Get cash movement ledger for a cashier.

**Query params**:  
- `cashier_id` (required for ACCOUNTS_TEAM/PRODUCER; optional for ACCOUNTANT)

**Response**
```json
{
  "rows": [
    {
      "date": "2024-01-01",
      "type": "release|return|expense",
      "description": "string",
      "amount": "10000.00",
      "balance": "10000.00"
    }
  ],
  "summary": {
    "total_received": "50000.00",
    "total_spent": "20000.00",
    "balance": "30000.00"
  }
}
```

---

### `GET /projects/{project_id}/cash-position`
Running float summary for all cashiers.

**Response**: `CashPositionByCashierRow[]`

---

### `GET /projects/{project_id}/fund-requests`
List fund requests.

**Query params**: `status` (FundRequestStatus, optional), `cashier_id` (optional)

**Response**: `FundRequestOut[]`

---

### `POST /projects/{project_id}/fund-requests`
**Role: ACCOUNTANT only**. Request float from head office.

**Request body**
```json
{
  "amount_requested": "10000.00",
  "note": "string"
}
```

**Response**: `FundRequestOut`

---

### `POST /fund-requests/{request_id}/fulfill`
**Role: ACCOUNTS_TEAM, ADMIN**. Approve request and create a fund release.

Header: `X-Client-Id` (optional)

**Request body**
```json
{
  "amount": "10000.00",
  "mode": "release",
  "reference_no": "string",
  "note": "string",
  "release_date": "2024-01-01"
}
```

**Response**: `FundReleaseOut`

---

### `POST /fund-requests/{request_id}/decline`
**Role: ACCOUNTS_TEAM, ADMIN**. Decline a fund request.

**Request body**: `{ "note": "string" }`

**Response**: `FundRequestOut`

---

## 17. Inventory

### `GET /projects/{project_id}/inventory`
Approved and released entries grouped by department.

**Response**
```json
{
  "departments": [
    {
      "name": "string",
      "total": "50000.00",
      "items": [
        {
          "id": "uuid",
          "entry_number": "ENT-001",
          "description": "string",
          "vendor_name": "string",
          "category": "string",
          "net_payable": "5000.00",
          "status": "APPROVED"
        }
      ]
    }
  ],
  "grand_total": "50000.00"
}
```

---

## 18. Sheets (Excel / Daily Sheets)

### `GET /projects/{project_id}/sheets`
List all sheet dates (from files + entry dates).

**Response**: `[{ "date": "2024-01-01", "exists": true, "download_url": "string", "entry_count": 5 }]`

---

### `GET /projects/{project_id}/sheet/{sheet_date}`
Check whether a daily sheet exists.

**Response**: `{ "sheet_url": "string|null", "sheet_exists": true, "date": "2024-01-01" }`

---

### `GET /projects/{project_id}/sheet/{sheet_date}/download`
Download daily Excel sheet (generates if not exists).

**Response**: FileResponse (Excel)

---

### `POST /projects/{project_id}/sheet/{sheet_date}/regenerate`
Queue sheet regeneration as a background task.

**Response**: `{ "message": "Sheet regeneration queued" }`

---

### `POST /projects/{project_id}/sheet/{sheet_date}/send-email`
**Role: ADMIN**. Queue sheet email send.

**Response**: `{ "message": "Email send queued" }`

---

### `GET /projects/{project_id}/payment-requisitions` *(sheets context)*
List stamped PRs (see [Payment Requisitions](#14-payment-requisitions-pr)).

**Response**: PR metadata list with `pr_number`, `entry_count`, `primary_date`, `download_url`.

---

## 19. Search

### `GET /search`
Global search across entries, budget lines, and vendor summaries.

**Query params**

| Param | Type | Required | Description |
|---|---|---|---|
| `q` | `string` | yes | Min 2 characters, case-insensitive ILIKE |
| `limit` | `int` | no | Max results per type |

**Response**
```json
{
  "budget_lines": [ BudgetLineSearchRow ],
  "entries": [ EntrySearchRow ],
  "vendor_summaries": [ VendorSummaryRow ],
  "truncated": { "budget_lines": false, "entries": true, "vendor_summaries": false }
}
```

---

## 20. Realtime (SSE)

Endpoints emit `text/event-stream` Server-Sent Events for collaborative editing.

> EventSource cannot send headers — pass auth as `?token=<jwt>`.

### `GET /projects/{project_id}/budget-lines/stream`
Live CRUD events for budget lines.

**Auth**: Bearer header OR `?token=<jwt>`

**Events**: `{"type": "created|updated|deleted", "data": BudgetLineOut}`

---

### `GET /projects/{project_id}/entries/stream`
Live CRUD events for entries.

**Auth**: Bearer header OR `?token=<jwt>`

**Events**: `{"type": "created|updated|deleted", "data": EntryOut}`

---

## 21. Roles & Authorization

### Role List

| Role | Scope | Description |
|---|---|---|
| `admin` | Global | Full system access |
| `producer` | Global | Sees all projects, broad read/write |
| `executive_producer` | Per-project | Executive oversight on assigned projects |
| `ceo` | Global | PR approval authority |
| `finance_controller` | Global | PR approval authority |
| `audit` | Global | PR approval authority |
| `accounts_team` | Global | Finance/accounts operations |
| `accountant` | Per-project | Entry creation, PR preparation (assigned projects only) |

### Global Roles (see all projects without explicit assignment)
`admin`, `producer`, `audit`, `finance_controller`, `ceo`, `accounts_team`

### Per-Project Roles (need a `ProjectAssignment` record)
`accountant`, `executive_producer`

### PR Approval Chain
A PR routes through approver roles in order. Each role must approve before advancing.  
Typical chain: `audit → finance_controller → ceo`

---

## 22. Common Patterns

### Authentication
```
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

Token expiry: **24 hours**. Obtained from `POST /auth/login`.

### Idempotency / Collaborative Editing
Pass a `X-Client-Id` header on mutation requests. The SSE stream filters out events originated by the same client ID so your own saves don't trigger re-fetches.

```
X-Client-Id: some-browser-tab-uuid
```

### Soft Deletes
Deleted records are never hard-deleted — they are marked `is_deleted = true`. They remain in the database for audit trail purposes and will not appear in list responses.

### Pagination
Paginated responses include:
```json
{ "total": 100, "page": 1, "pages": 2 }
```

### Error Responses
```json
{ "detail": "Human-readable error message" }
```

HTTP status codes used: `400`, `401`, `403`, `404`, `409`, `422`, `500`.

### File Downloads
All Excel exports respond with:  
`Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`  
`Content-Disposition: attachment; filename="...xlsx"`

### Health Check
```
GET /health  →  { "status": "ok" }
```
No auth required.
