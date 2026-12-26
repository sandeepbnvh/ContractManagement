# Technical Audit — ContractManagement

**Branch:** `feat/enterprise-audit-hardening` (branched from `main` @ `d5dab7d`)  
**Baseline:** 92/92 tests passing (40 suites, 0 failed), `npx cds compile srv --to csn` clean  
**Scope:** Full audit of CDS schema, backend handlers, financial accounting & Indian GST/TDS readiness, SAPUI5 frontend, security, testing, CI/CD, and production reliability.

> **Disclaimer:** This audit identifies engineering, security, accounting, and tax-architecture gaps. It does **not** certify statutory or legal compliance under Indian GST / Income Tax law. All tax rates and statutory rules must be configured and verified with a qualified Chartered Accountant / tax advisor before production filing.

---

## Executive Summary

| Priority | Count | Key Themes |
|---|---|---|
| **P0 — Critical** | 12 | Missing invoice reconciliation & currency consistency, cross-currency dashboard sums, non-atomic `recordPayment` + missing ledger/reversal, zero GST/TDS model, invalid contract dates/overlaps, PO limit UPDATE bypass, mutable historical financial records, timesheet double-billing race, Git-tracked DB files (`postgres*`), disabled Postgres TLS verification |
| **P1 — High** | 14 | Binary float money arithmetic (`Number`/`parseFloat` + `±0.009` tolerance), duplicate PO budget guard, in-process mutexes, unrestricted file/avatar uploads, `app/router/xs-app.json` auth route mismatch (`completePasswordReset` missing, admin `resetPassword` public), raw invite tokens in API responses, missing HTTP security headers/CSRF, unscoped AI queries, `AiCopilot` fail-open XSS fallback, dashboard `$top=50/100` truncation, `₹` vs `USD/$` label mismatch, `TimesheetsObjectPage._isAdminUser()` wrong property (`userType` vs `Role`), missing unique constraints (`Users`, `CustomerPOs`, `VendorInvoices`) |
| **P2 — Medium** | 15+ | JWT revocation on password reset, in-memory rate-limit Map growth, duplicate reminder race in `daily-jobs.js`, missing `@changelog` fields, oversized controllers (`BaseController.js` 1,061L, `TimesheetsObjectPage` 567L, `dashboard` 525L), 0% i18n in XML views, 139 `!important` CSS rules, `index.html` hardcoded `sapUiSizeCompact`, missing backup/restore scripts, CI/CD gaps |
| **P3 — Low** | 10+ | CSV delimiter inconsistency, silent error catches, `localStorage` cleanup on logout, env var docs, logger redaction keys |

---

## Confirmed Issues vs Potential Risks

### P0 — Critical Confirmed Issues

1. **No invoice line-item / header total reconciliation** (`srv/handlers/invoices-handler.js`)
   - Customer and Vendor invoice saves do not verify `quantity * rate === amount`, `sum(items) === subtotal`, or `subtotal + tax === totalAmount`, nor reject negative/zero line amounts.
2. **Cross-currency summing on Dashboard KPIs** (`srv/handlers/dashboard-handler.js:97-105`)
   - Aggregates `totalValue`, `valueLimit`, and `totalAmount` across mixed currencies without grouping by `currency_code`.
3. **Missing currency & FK relationship validation across Contract / PO / Invoice** (`srv/handlers/invoices-handler.js`, `srv/handlers/contracts-handler.js`)
   - Does not verify contract exists & is `ACTIVE`, partner matches contract, PO belongs to contract, items belong to parent contract/PO, or currency equality.
4. **Non-atomic `recordPayment` + missing `Payments` ledger / reversal / AP partial payments** (`srv/handlers/invoices-handler.js:353-381,514-525`)
   - Read-modify-write without conditional `WHERE paidAmount = :oldPaid` or row lock; uses `±0.009` float tolerance; no individual payment records or `reversePayment`; `VendorInvoices.pay` only supports lump sum.
5. **No Indian GST or TDS data model / engine** (`db/schema/invoices.cds`, `db/schema/business-partners.cds`)
   - Only scalar `taxAmount` and generic `taxId`. Missing CGST/SGST/IGST/UTGST/Cess, HSN/SAC, taxability classes, reverse charge, tax-inclusive/exclusive pricing, effective-dated rules, historical tax snapshots, credit/debit notes, TDS config/deductions, and e-invoicing readiness fields.
6. **No contract date validation on CREATE/UPDATE/`amend`/`renew`** (`srv/handlers/contracts-handler.js:24-48,109-175`)
   - Allows `endDate < startDate`; `renew` defaults to a 0-day contract overlapping `current.endDate`; `amend` allows reducing `totalValue` below already billed amounts.
7. **PO allocation & limit check UPDATE bypass** (`srv/handlers/contracts-handler.js:228-230,265-267`)
   - `if (!poId || !amt) return;` skips validation when updating `allocatedAmount`/`orderedAmount` without resending `po_ID`, or when passing `<= 0`.
8. **Historical financial data is mutable** (`srv/handlers/invoices-handler.js`, `srv/handlers/contracts-handler.js`)
   - No field lock on `SENT`/`PARTIALLY_PAID`/`PAID`/`APPROVED`/`CLOSED` invoices, POs, PO items, or active contract items. `paidAmount`/`paidAt` can be patched directly.
9. **Timesheet billing race & orphan draft locks** (`srv/handlers/invoices-handler.js:84-239`)
   - Non-atomic selection/locking of timesheets; `PATCH` missing from `preventBilledTimesheetMutation` (`srv/handlers/timesheets-handler.js:167`).
10. **Git-tracked database files** (repo root: `postgres`, `postgres-shm`, `postgres-wal`)
    - Not covered by `.gitignore`.
11. **PostgreSQL TLS verification disabled** (`package.json:66-68,84-86`)
    - `"ssl": { "rejectUnauthorized": false }` in `[supabase]` and `[production]`.
12. **Non-atomic `transitionStatus`** (`srv/handlers/workflow-helper.js:90-110`)
    - `UPDATE ... WHERE ID = id` lacks `status_code = fromStatus` condition and affected-row check.

### P1 — High Confirmed Issues

13. **Floating-point arithmetic for money** across `invoices-handler.js`, `contracts-handler.js`, `ai-assistant-handler.js`.
14. **Duplicate `CustomerInvoices` PO budget guard** (`invoices-handler.js:549-583`) and dead `VendorPOs.poType_code` check (`:615-626`).
15. **Missing unique constraints** on `Users(username)`, `Users(email)`, `CustomerPOs(customerContract, poNumber)`, `VendorInvoices(vendor, vendorInvoiceRef)`, `ContractVersions(contractType, contractId, versionNumber)` + missing `PARTIALLY_PAID`/`CANCELLED` rows in `InvoiceStatuses.texts.csv`.
16. **Unrestricted file uploads** in `attachments-handler.js` and `users-handler.js` (no MIME/extension allowlist, no download `Content-Disposition: attachment` / `X-Content-Type-Options: nosniff`).
17. **Approuter auth route mismatch** (`app/router/xs-app.json:12`): missing public `completePasswordReset`, wrongly exposes Admin-only `resetPassword` and non-existent `setPassword`.
18. **Raw invite tokens returned in HTTP response bodies** (`auth-handler.js:186-187,256`). *(Note: kept only when `NODE_ENV !== 'production'` or removed if UI supports it — check existing tests before changing API contract!)*
19. **Missing HTTP security headers** in `srv/server.js`.
20. **`AiCopilot.controller.js:11-17` fail-open XSS fallback** when `window.DOMPurify` is missing.
21. **`TimesheetsObjectPage.controller.js:43-50` `_isAdminUser()` bug**: checks `oUser.userType === "ADMIN"` instead of `oUser.Role === "ADMIN"`.
22. **Dashboard currency label mismatch**: `cardFinancialsChart` labels `₹` values as `USD`/`$`.
23. **Density bug**: `index.html:37` hardcodes `sapUiSizeCompact`, leaving both `sapUiSizeCompact` and `sapUiSizeCozy` on touch devices.
24. **Unescaped OData `$filter` string interpolation** in `BaseController.js:382-384` and `App.controller.js:139`.
25. **Dashboard/Reports `$top=50/100` client-side aggregation caps**.
26. **Unscoped `CollaborationService` access** (`srv/services-auth.cds:180-181`).

### Potential Risks (Non-Immediate / Architectural)

- In-process `_limitLocks` and `_rateBuckets` do not coordinate across multiple Node instances / replicas.
- Indirect prompt injection via DB text fields (`Notes.content`, `Timesheets.taskDetails`) sent to LLM system prompts.
- Dual change-tracking (`@cap-js/change-tracking` + `audit-log-handler.js`) can produce duplicate entries.
- Full-table scans in `sequence-helper.js` fallback (`scanMaxExisting`).
- PostgreSQL `Timestamp` columns lack timezone info (handlers consistently write ISO UTC strings).

---

## Phased Implementation Plan

| Phase | Deliverables | Status |
|---|---|---|
| **Phase 1** | Repository audit, feature branch, baseline tests, `docs/TECHNICAL_AUDIT.md` | Done |
| **Phase 2** | Additive DB schema (`db/schema/tax.cds`, GST/TDS/snapshot extensions, missing `@assert.unique`, `InvoiceStatuses.texts.csv`, `db/migrations/002-enterprise-audit-schema.sql`) | Next |
| **Phase 3** | Decimal-safe `BigInt` financial engine (`srv/lib/financial-engine.js`) | Planned |
| **Phase 4** | Configurable effective-dated Indian GST/TDS engine (`srv/lib/tax-engine.js`) | Planned |
| **Phase 5** | Backend integrity & concurrency hardening (`workflow-helper.js`, `contracts-handler.js`, `invoices-handler.js`, `dashboard-handler.js`, `timesheets-handler.js`, `daily-jobs.js`) | Planned |
| **Phase 6** | UI5 high-impact fixes (`AiCopilot`, `TimesheetsObjectPage`, `index.html`, `Component.js`, `dashboard`, `App`, `BaseController`) | Planned |
| **Phase 7** | Security & reliability (`git rm --cached postgres*`, `.gitignore`, `xs-app.json`, upload allowlists/headers, security headers, JWT `passwordChangedAt`, logger redaction, backup/restore scripts, CI workflow, `.env.example`, `DEPLOY_AND_ROLLBACK.md`) | Planned |
| **Phase 8** | Comprehensive new tests (financial engine, GST/TDS engine, enterprise integrity/concurrency/security) + full regression run + builds | Planned |

---

*See final summary upon completion for exact files changed, tests executed, and remaining backlog items.*
