# Admin Access & Employee Deactivation — Design

Date: 2026-12-31

## Goal
Give admins a dedicated Admin Panel that (1) holds the payslip upload (moved off the main screen), and (2) lets them deactivate employees who left the company so they can no longer retrieve payslips. Reactivation is supported.

## Decisions
- Deactivation: single (per-employee) and bulk (paste / upload list of account numbers).
- Storage: new `Status` tab in the existing Google Sheet — columns `Account No`, `Status` (`Active`/`Inactive`), `Updated`. Absent from tab = Active. Missing tab = everyone Active (fail-open so a setup mistake cannot lock out the company).
- Deactivated employee message: "Your account is deactivated. Please contact HR." Shown after step 1 (account number); last name is not requested.
- Admin password is re-entered for every deactivate/reactivate action (bulk: once per batch, after preview). Apps Script re-verifies the password on every admin call.

## Front end (`index.html`)
- "⚙️ Admin" toggle → password login → Admin Panel with tabs:
  - **Upload Payslips** — existing Excel/CSV/TXT upload, moved here; removed from main screen.
  - **Employees** — search by account no. or name; shows Active/Inactive; Deactivate/Reactivate button (confirm box with account no., name, password field).
  - **Deactivated** — its own tab (added 2026-12-31 after first live test): lists all currently Inactive accounts with a count and a Reactivate button.
  - **Bulk Deactivate** — paste account numbers (newline/comma separated) or upload one-column Excel/CSV/TXT; preview ("N accounts, M not found"); confirm with password.
- Logout button re-locks the panel.
- Employee flow: if account is Inactive after step 1, show the deactivated message and stop.

## Apps Script (backend, security boundary)
New code kept in the repo at `docs/apps-script-status.gs` for pasting and redeploying as a new version.
- `GET ?acct=&lastname=` — checks `Status` tab first; Inactive → returns `{status:'inactive'}`.
- `GET ?action=getStatus&password=&q=` — search an account / list Inactive accounts.
- `POST {action:'setStatus', password, acct, status}`
- `POST {action:'bulkSetStatus', password, accts[], status}` — returns updated and not-found lists.
- Upload POST also re-verifies the password.

## Errors
- Wrong password → "Wrong password", nothing changed.
- Network/Apps Script failure → error message, Status tab unchanged.
- Bulk: unknown accounts reported and skipped.

## Testing
- Front end: headless browser with mocked Apps Script (admin tabs, bulk parsing, deactivated message).
- Apps Script: manual checklist after redeploy — one deactivate, one reactivate, one bulk run, an inactive lookup.
- Update `CHANGELOG.md`, `CLAUDE.md`, `resume.md`.

## Known trade-off
The deactivated message reveals that an account number exists, but only to someone entering an inactive account number.
