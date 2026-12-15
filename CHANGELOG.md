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
