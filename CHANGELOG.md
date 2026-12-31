# Changelog

Tracks notable updates to the payslip parsing logic in `index.html`, especially
changes driven by new `Response` text formats coming from the Google Sheet.
Keeping this updated lets future sessions quickly trace what formats are
already supported instead of re-deriving it from the regexes.

## 2026-12-15 — "Name : … Gross salary= … Net Salary=" CSV format

Payroll now exports payslips as CSV with each field in its own column
(tab-joined on upload). The date is a bare leading `MM/DD/YYYY` (no `Date:`),
and `=.` means an empty field:

```
12/15/2026 <TAB>Name :Patani, Jude Hitalia,<TAB>DAYS=10,<TAB>OVERTIME=16,<TAB>...<TAB>Gross salary=9,191.41,<TAB>DEDUCTIONS : CONTRIBUTION(<TAB>SSS=450.,<TAB>PHIC=172.66,<TAB>PAG-IBIG=200.,<TAB>)<TAB>VALE=.,<TAB>ST PETER=.,<TAB>HDMF LOAN DED.=.,<TAB>OTHERS=.,<TAB>CASH ADVANCE=.,<TAB>Net Salary=8,368.75
```

**Change:**
- Upload now joins columns B..end into `Response` (2-column files unchanged).
- `extractDate()` falls back to a leading `MM/DD/YYYY`.
- `buildPayslipCard()` routes text matching `Name :` + `Gross salary=` to
  `buildPayslipCardV3()` / `parsePayslipV3()`.
- Items inside `CONTRIBUTION( )` are shown as contributions; other non-empty
  fields after `)` as deductions; attendance counts go under "Pay Details".
- If Gross − listed deductions differs from `Net Salary` by more than ₱1, an
  "Other adjustments" line makes the card balance (e.g. Alisen sample: ₱833.97
  gap, cause unconfirmed with payroll). `late Deduct Amount` is informational only.

### 2026-12-15 (follow-up) — Gross Pay Breakdown on the CSV-format card

`buildPayslipCardV3()` shows a "Gross Pay Breakdown" block above Gross Pay:
quantities per component (Days Worked, Overtime, Night Diff., Legal/Special
Holiday), then Late/Undertime quantities and `Late Deduction` as a peso amount
when `late Deduct Amount` > 0. The CSV carries counts only, not per-component
peso amounts, so the breakdown can't split Gross into pesos without rates.
SSS/PHIC/PAG-IBIG are grouped under "Contributions" with a subtotal; other
deductions sit under "Other Deductions".

## 2026-12-29 — Undertime in minutes, UT Deduct, and a separate Allowance block

Payroll's CSV format changed again:

```
12/29/2026 Name :Baloca, Meabill Dellava,DAYS=4,OVERTIME=5.5,Night DIFF.=0,Night DIFF. OT=0,LEG HOLIDAY=0,SPECIALL HOL=0,LATE MIN.=22,UNDER TIME Minutes=0,late Deduct Amount=25.21,UT Deduct=.,Gross salary=2,647.45,DEDUCTIONS : CONTRIBUTION(SSS=125.,PHIC=54.37,PAG-IBIG=84.89,)SSS Loan DED.=.,VALE=.,ST PETER=.,HDMF LOAN DED.=.,OTHERS=.,CASH ADVANCE=.,Net Salary=2,383.19 ALLOWANCE( AMT:1600-less 8 Days: 426.67=1173.33333333333
```

**Changes to `parsePayslipV3()` / `buildPayslipCardV3()`:**
- Undertime is now reported in **minutes** (`UNDER TIME Minutes`) with its own
  peso deduction, `UT Deduct`. The older `UNDER TIME HRS.` field (hours, no
  separate deduction) is still recognized for older files. `V3_ATTENDANCE`
  entries now carry a `unit` (`days`/`hrs`/`min`) instead of a hardcoded map,
  so Late and the new Undertime field both read as minutes.
- A trailing **ALLOWANCE( AMT:<base>-less <N> Days: <amount>=<net> )** block is
  parsed separately from salary — before the salary deductions are bucketed,
  so it isn't mistaken for an "Other Deduction" or thrown into the adjustment
  math. It's returned as `allowance: { base, lessDays, lessAmt, net }`.
- The card's salary footer label changed from "NET PAY" to "**NET SALARY**".
  When an allowance block is present, a separate "Allowance" section and a
  "**NET ALLOWANCE**" footer are appended below it — shown on its own, not
  combined into one total, since payroll pays it separately from salary.

## 2026-06-16 — Earnings breakdown support

Google Sheet started producing `Response` text with an earnings breakdown
before the `GROSS:` total, e.g.:

```
Date:06/15/2026 Toledo, Darwin Gabarda  SALARY:10,691.31 Earnings: 9,870. +1,678.(Fr.+Ml.)= GROSS:11,548. LESS:PREM (05/26) = 856.69,  Total Less= 856.6875   TOTAL PAY:10,691.31     *This is a system-generated msg. Please do not reply
```

Confirmed variants (all handled by the same regex, since the parenthesized
label is treated as an opaque string):

- Single component: `Earnings: 9,730. +550.(Meal)= GROSS:10,280.`
- Combined components: `Earnings: 9,870. +1,678.(Fr.+Ml.)= GROSS:11,548.`
- Multiple combined components: `Earnings: 7,800. +4,565.(Fr.+Ml.+Acmd)= GROSS:12,365.`
- Multiple deduction lines also confirmed working: `LESS:PREM (05/26) = 1,314., St. Peter (1100)= 550.,  Total Less= 1864`

**Change:** `parsePayslip()` in `index.html` now also extracts
`earningsBase`, `earningsExtra`, `earningsExtraLabel` via:

```js
/Earnings:\s*([\d,]+)\.?\s*\+\s*([\d,]+)\.?\(([^)]+)\)\s*=/i
```

`buildPayslipCard()` renders these as two extra rows ("Basic Pay" and
"+ <label>") above "Gross Earnings" whenever `earningsBase` is present.
If the `Response` text has no `Earnings:` breakdown (old format), those
rows are skipped and the card looks the same as before.

Existing fields (`SALARY:`, `GROSS:`, `LESS:` deductions, `Total Less=`,
`TOTAL PAY:`, name/date extraction) required no changes — the new format
is a superset of the old one.

## 2026-12-31 — Admin panel and employee deactivation

- Admin toggle now opens a tabbed panel: Upload Payslips (moved here; now also accepts `.txt`), Employees (search, Deactivate/Reactivate), Deactivated (list of deactivated employees with count and Reactivate), Bulk Deactivate (paste or upload account numbers; dry-run preview, then confirm).
- `.txt` payslip uploads are split on tabs by a dedicated path in the upload handler (SheetJS would split `.txt` on commas and break `Name :Patani, Jude,`). `.xlsx`/`.csv` still go through SheetJS.
- Deactivation state lives in a `Status` tab of the Sheet (`Account No`, `Status`, `Updated`); absent = Active, no tab = everyone Active.
- Apps Script code for this is `docs/apps-script-status.gs` (wiring steps in its header). It must be pasted in and redeployed as a new version.
- Employee flow: step 1 calls `?action=checkStatus&acct=`; an inactive account gets "Your account is deactivated. Please contact HR." and is never asked for a last name (fails open if the check errors). The `?acct=&lastname=` lookup also returns `{status:'inactive'}` (server-side enforcement).
- Admin password is re-entered for every deactivate/reactivate and once per bulk batch; the upload POST sends the session password for the server to re-verify.

### 2026-12-31 (follow-up) — Export employees to Excel

Employees tab has an "Export all employees (Excel)" button. It calls `?action=listEmployees&password=` (new, in `docs/apps-script-status.gs`) and downloads `employees-YYYY-MM-DD.xlsx` with columns Account No, Name, Status (sorted by name). Delete the rows you want to keep active and upload the file in Bulk Deactivate (column A is read; header skipped). Requires pasting the updated `Status.gs` and redeploying.
