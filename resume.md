# resume.md — Session Handoff

Read this first when picking the project back up. See [CLAUDE.md](CLAUDE.md) for architecture and [CHANGELOG.md](CHANGELOG.md) for supported payslip formats.

## Project
Photoline HR Payslip Inquiry System — a single-file HTML chatbot (`index.html`, no build step). Employees enter their 8-digit account number, then their last name, to retrieve a payslip. An admin uploads payroll Excel files.

- Repo: https://github.com/photolinepayroll/payslip-chatbot (branch `main`, deployed via GitHub Pages)
- Backend: Google Apps Script (`SHEET_URL` in `index.html`) over a Google Sheet (`Account No`, `Response`)
- Local copy: `D:\payslip-chatbot` (cloned 2026-12-15, at commit `18850d4`)

## Current state
Uncommitted (2026-12-15): support for the new CSV payslip format (`parsePayslipV3` in index.html; CHANGELOG.md and CLAUDE.md updated). The parser was checked with the Patani and Alisen samples in node; it has not been tested in a browser or with a real upload. Otherwise in sync with `origin/main`. Recent commits (newest first):

- `18850d4` Exclude bare "M Free"/"M Late" fragments from the Deductions list
- `8a02470` Show computed per-line penalty amount in Late/Undertime section
- `e3f1f88` Fix Late/Undertime tagging and Total Penalty for mixed-case "Free"
- `0d08d3e` Fix earnings breakdown regex to handle decimal centavos
- `57e728d`, `8c3bd1b`, `5cbde72`, `6497f94` In-app browser gate (Taglish copy, always shown in in-app browsers)
- `b08f242`, `fd458b0`, `c653abd` Web manifest and icons for Add to Home Screen

Specs and plans for the homescreen shortcut and in-app browser gate are in `docs/superpowers/`.

## Things to remember
- The Apps Script must be redeployed as a new version after any code change; saving alone is not enough.
- `SHEET_URL` is public; the Apps Script is the security boundary (name check and admin password are server-side).
- Payslip text is parsed client-side by regex in `parsePayslip` / `parsePayslipNew`. When the Sheet's `Response` format changes, update the parser and add an entry to CHANGELOG.md.
- Excel upload detects header rows by content (column A with no digit), not by row index.

## Other branches
`claude/affectionate-gauss-t0bou8`, `claude/magical-feynman-cfn3xj` and `claude/resume-resume-md-vyj40f` have no commits beyond `main`.

## Open items
None recorded. Add next steps here as they come up.
