# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Single-file HTML chatbot (`index.html`) for Photoline HR payslip inquiries. Employees enter their 8-digit account number and last name to retrieve their payslip. An admin can upload payroll data via Excel file.

## Architecture

Everything is in `index.html` — no build step, no dependencies to install. It is deployed via GitHub Pages (main branch).

**Data flow:**
- Payroll data is stored in a Google Sheet with two columns: `Account No` and `Response`
- A Google Apps Script (`SHEET_URL` in the HTML) acts as the backend API
- Admin uploads Excel → HTML parses it with xlsx.js → POST to Apps Script → appended to Sheet
- Employee queries → GET to Apps Script with `?acct=xxx&lastname=yyy` → Apps Script filters and returns only matching rows

**Two-step employee auth:**
1. Employee enters account number
2. Bot asks for last name → sent to Apps Script for server-side verification against name embedded in the `Response` text

**Apps Script endpoints:**
- `GET ?acct=xxx&lastname=yyy` — returns matching payslip rows (filtered server-side)
- `GET ?action=checkPassword&password=xxx` — verifies admin password (password stored only in Apps Script)
- `POST` with `{ rows: [...], password }` — saves uploaded records to the Sheet (password re-verified server-side)
- `GET ?action=checkStatus&acct=xxx` — `{state:'active'|'inactive'}` (no password; used at employee step 1)
- `GET ?action=getStatus&password=xxx&q=yyy` — admin search plus list of Inactive accounts
- `POST { action:'setStatus', password, acct, status }` and `{ action:'bulkSetStatus', password, accts, status, dryRun? }` — change employee status (password re-checked on every call)

## Deployment

Push to `main` branch → GitHub Pages auto-deploys. No build process needed.

The Google Apps Script must be redeployed (new version) whenever its code changes — saving alone is not enough.

## Key Implementation Notes

- `SHEET_URL` is publicly visible in HTML source — the Apps Script is the security boundary
- Date sorting uses `toInputDate()` to convert `MM/DD/YYYY` → `YYYY-MM-DD` before comparing
- Excel upload skips rows where column A has no digit (header detection by content, not row index)
- Payslip text in `Response` column is a structured string parsed client-side via regex (see `parsePayslip`, `parsePayslipNew`, and `parsePayslipV3` for the tab-separated `Name : … Gross salary= … Net Salary=` CSV format; see CHANGELOG.md)
- Excel/CSV upload joins columns B..end (tab-separated) into `Response`, so both 2-column and one-field-per-column files work
- `extractDate()` accepts either `Date:MM/DD/YYYY` or a bare leading `MM/DD/YYYY` (new CSV format)
- `buildPayslipCard()` picks the card by format: `Name :` + `Gross salary=` → `buildPayslipCardV3`; ALL-CAPS `EARNINGS:` → `buildPayslipCardNew`; otherwise the old-format card
- `parsePayslipV3` cuts off a trailing `ALLOWANCE( AMT:<base>-less <N> Days: <amount>=<net> )` block *before* bucketing deductions, so it isn't misread as an "Other Deduction"; it's returned as `allowance: { base, lessDays, lessAmt, net }` and shown separately ("NET ALLOWANCE") from the "NET SALARY" footer — payroll pays it as a separate amount, not combined into one total
- `V3_ATTENDANCE` entries carry `{ label, unit }` (`days`/`hrs`/`min`); Late and Undertime are both reported in minutes in the current format (`LATE MIN.`, `UNDER TIME Minutes`), each with its own peso deduction field (`late Deduct Amount`, `UT Deduct`)
- `_pendingAcct` variable holds the account number between the two-step auth flow
- Employee status (Active/Inactive) is kept in the Sheet's `Status` tab; the Apps Script code is `docs/apps-script-status.gs` and must be pasted into the real script and redeployed. Admin UI is the tabbed `#adminPanel` (Upload / Employees / Bulk Deactivate); `_adminPw` holds the session password in memory only
- `.txt` uploads are split on tabs in the upload handler (not via SheetJS, which splits on commas)
- Tests: `node --test tests/*.test.js` (use the glob; `tests/` alone fails on this Node). UI tests use preinstalled Playwright with a mocked Apps Script URL
