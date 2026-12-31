# resume.md — Session Handoff

Read this first when picking the project back up. See [CLAUDE.md](CLAUDE.md) for architecture and [CHANGELOG.md](CHANGELOG.md) for supported payslip formats.

## Project
Photoline HR Payslip Inquiry System — a single-file HTML chatbot (`index.html`, no build step). Employees enter their 8-digit account number, then their last name, to retrieve a payslip. An admin uploads payroll Excel files.

- Repo: https://github.com/photolinepayroll/payslip-chatbot (branch `main`, deployed via GitHub Pages)
- Backend: Google Apps Script (`SHEET_URL` in `index.html`) over a Google Sheet (`Account No`, `Response`)
- Local copy: `D:\payslip-chatbot` (cloned 2026-12-15, at commit `18850d4`)

## Current state
Working tree in sync with `origin/main`. The tab-separated CSV payslip format (`Name : … Gross salary= … Net Salary=`) is live via `parsePayslipV3` / `buildPayslipCardV3` in index.html. The card groups SSS/PHIC/PAG-IBIG under "Contributions" with a subtotal, lists other deductions under "Other Deductions", and adds an "Other adjustments" line when Gross − listed deductions ≠ Net Salary. A "Gross Pay Breakdown" block above Gross Pay shows component quantities (days/hrs/min) and the Late/Undertime deduction amounts when above zero. As of the 2026-12-29 format change, Undertime is read in minutes (`UNDER TIME Minutes`, like Late) with its own `UT Deduct` field, and a trailing `ALLOWANCE(...)` block is parsed out separately and shown as its own "NET ALLOWANCE" line below "NET SALARY" (not combined into one total — payroll pays it separately). Checked in node against the Baloca (new) and Alisen/Patani-style (older) samples; it has **not** been tested with a real upload on the live page. Recent commits (newest first):

- `f9b6632` Add Gross Pay Breakdown block to new-format payslip card
- `5a67148` Update resume.md and CLAUDE.md for new CSV payslip format
- `9ca0be2` Group contributions with subtotal on new-format payslip card
- `0a72160` Support new tab-separated "Name : … Gross salary= … Net Salary=" payslip format
- `18850d4` Exclude bare "M Free"/"M Late" fragments from the Deductions list
- `8a02470` Show computed per-line penalty amount in Late/Undertime section
- `e3f1f88` Fix Late/Undertime tagging and Total Penalty for mixed-case "Free"
- `0d08d3e` Fix earnings breakdown regex to handle decimal centavos
- `57e728d`, `8c3bd1b`, `5cbde72`, `6497f94` In-app browser gate (Taglish copy, always shown in in-app browsers)
- `b08f242`, `fd458b0`, `c653abd` Web manifest and icons for Add to Home Screen

`9896a44` (Undertime in minutes / `UT Deduct` / separate Allowance block, 2026-12-29 format) is committed.

**Admin panel + employee deactivation (2026-12-31, branch `claude/dreamy-volta-agk7jh`, not yet merged to `main`):** tabbed admin panel (Upload incl. `.txt` / Employees / Bulk Deactivate), `Status` tab in the Sheet, employee step-1 `checkStatus` block. Spec and plan are in `docs/superpowers/specs|plans/2026-12-31-admin-access-deactivate*`. Front end is done and tested (`node --test tests/*.test.js`, 17 passing); the Apps Script side is `docs/apps-script-status.gs` and is **not deployed yet**.

Specs and plans for the homescreen shortcut and in-app browser gate are in `docs/superpowers/`.

## Things to remember
- The Apps Script must be redeployed as a new version after any code change; saving alone is not enough.
- `SHEET_URL` is public; the Apps Script is the security boundary (name check and admin password are server-side).
- Payslip text is parsed client-side by regex in `parsePayslip` / `parsePayslipNew`. When the Sheet's `Response` format changes, update the parser and add an entry to CHANGELOG.md.
- Excel upload detects header rows by content (column A with no digit), not by row index.

## Other branches
`claude/affectionate-gauss-t0bou8`, `claude/magical-feynman-cfn3xj` and `claude/resume-resume-md-vyj40f` have no commits beyond `main`.

## Open items
- Test one real CSV upload on the live page, then look the account up by account no + last name. This confirms the column layout (account no in column A, date in column B) and that the Apps Script's last-name check passes.
- Ask payroll what the ₱833.97 gap is in the Alisen sample (listed deductions ₱4,918.81 vs Gross − Net ₱5,752.78); until then it shows as "Other adjustments".
- Test the 2026-12-29 format on the live page once payroll uploads a file with it: confirm Undertime shows in minutes with a deduction amount, and that the Allowance section renders correctly below NET SALARY.
- Apps Script: add `docs/apps-script-status.gs` as a separate file `Status.gs`, and replace the functions in Code.gs with `docs/apps-script-Code.gs` (keep your own `const ADMIN_PASSWORD = '...'` line; the password is deliberately not in this public repo). Then Deploy > Manage deployments > New version.
- After redeploy, on the live page: deactivate one test account and confirm the employee sees "Your account is deactivated…", then reactivate it; run one bulk deactivate including a not-found number; confirm a payslip upload still works (`.xlsx`, `.csv` and tab-separated `.txt`).
- Known gap: the last-name check in `doGet` only recognises the old `Date:... NAME SALARY:` format; payslips in the new `Name :` CSV format skip it. Not changed.
