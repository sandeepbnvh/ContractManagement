# Real Database Test Report — ContractManagement

- **Date of Execution:** 2026-12-26
- **Branch:** `main` (post-merge of `feat/enterprise-audit-hardening` + live DB test fixes)
- **Database Type & Environment:** PostgreSQL (Supabase Pooler `aws-1-eu-west-1.pooler.supabase.com`, `CDS_ENV=supabase`) + SQLite `:memory:` unit/integration suite
- **Existing User Data Preserved:** Yes — **3 existing `Users`**, **1 `BusinessPartner`**, **1 `Consultant`**, **1 `Project`**, and **1 `CustomerContract`** preserved untouched.

---

## 1. Summary Scorecard

| Suite / Layer | Executed | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|
| **Unit & Integration (`npm test`)** | 112 | 112 | 0 | 0 | 43 suites (Financial BigInt engine, GST/TDS engine, Security/Integrity) |
| **Layer 1 — Real PostgreSQL DB (`test:data:verify`)** | All tables | Pass | 0 | 0 | Verified all counts, FKs, `paidAmount + outstandingAmount == totalAmount` |
| **Layer 2 — CAP / OData v4 Scenarios A–J (`test:data:scenarios`)** | 9 | 9 | 0 | 0 | Executed against live Supabase PostgreSQL via `cds.server` |
| **Layer 3 — Live Chrome Browser UI** | 0 | 0 | 0 | 1 (Blocked) | `Chrome DevTools MCP` timed out waiting for user's "Allow remote debugging?" dialog in Chrome |

---

## 2. Layer 1 — Real PostgreSQL Database Record Counts (Verified)

| Table | Verified Total | Seeded (`TESTERP-2026`) | Pre-Existing Preserved |
|---|---|---|---|
| `TaxCodes` | 6 | 6 | 0 |
| `TaxRules` | 5 | 5 | 0 |
| `TdsSections` | 3 | 3 | 0 |
| `BusinessPartners` | 11 | 10 (5 Cust + 5 Vend) | 1 |
| `Consultants` | 16 | 15 | 1 |
| `Users` | 7 | 4 (Admin, Cons, Cust, Vend) | 3 |
| `Projects` | 11 | 10 | 1 |
| `CustomerContracts` | 6 | 5 | 1 |
| `VendorContracts` | 5 | 5 | 0 |
| `CustomerPOs` | 5 | 5 | 0 |
| `VendorPOs` | 5 | 5 | 0 |
| `TimesheetHeaders` | 10 (+1 Scenario E) | 10+ | 0 |
| `Timesheets` | 50 (+1 Scenario E) | 50+ | 0 |
| `CustomerInvoices` | 20 (+3 Scenarios A/I/J) | 20+ | 0 |
| `VendorInvoices` | 15 (+1 Scenario B) | 15+ | 0 |
| `Payments` | 18 (+7 Scenarios A/B/I/J) | 25 total | 0 |

---

## 3. Layer 2 — End-to-End OData v4 Scenario Results (Supabase PostgreSQL)

| Scenario | Result | Observed Evidence / Reference IDs |
|---|---|---|
| **Scenario A — Customer Billing (AR + GST + Partial/Full Receipt)** | **PASS** | `CustomerInvoices(e023139d.../9e082766...)` -> `sendInvoice` (`SENT`) -> `recordPayment(500)` (`PARTIALLY_PAID`, `outstandingAmount=680`) -> `recordPayment(680)` (`PAID`, `outstandingAmount=0`) |
| **Scenario B — Vendor Payment (AP + GST + TDS + Partial/Final)** | **PASS** | `VendorInvoices(936f51bf...)` -> `approve` (`APPROVED`) -> `pay(500, tdsAmount=100)` (`PARTIALLY_PAID`) -> `pay(580)` (`PAID`) |
| **Scenario C & D — Dashboard KPIs & Contract Utilization** | **PASS** | `GET /odata/v4/analytics/DashboardOverview` returned `totalProjects=11`, `totalConsultants=16` |
| **Scenario E — Timesheet Rejection & Resubmission** | **PASS** | `TimesheetHeaders(783334d8...)` -> `submit` -> `rejectTimesheet` (`REJECTED`) -> `submit` -> `approve` (`APPROVED`) |
| **Scenario F & GST Guards — Overbilling & Inter-state CGST/SGST** | **PASS** | Overbilling rejected `400` (`exceeds Customer Contract Item cap`); `CGST+SGST` on `29 -> 27` rejected `400` (`CGST/SGST/UTGST cannot be charged on 'INTER_STATE' supply. Use IGST.`) |
| **Scenario G — Role-Based Access & Rate Redaction** | **PASS** | `Consultant` got `403` on `CustomerInvoices` and `null` buy/sell rates; `Customer` saw `0` `VendorInvoices`; `Vendor` saw `null` `sellRate` |
| **Scenario H — Duplicate Vendor Invoice Ref Prevention** | **PASS** | Duplicate `TESTERP-2026-VINV-01-EXT` rejected with `409 Conflict` |
| **Scenario I — Payment Reversal & Balance Restoration** | **PASS** | `reversePayment` on `CustomerInvoices(2b9002b5...)` restored `status_code='SENT'` and `paidAmount=0` |
| **Scenario J — Concurrent Payment Race Protection** | **PASS** | Parallel `recordPayment` on `CustomerInvoices(344ce687...)` returned `200` and `409` (`Concurrent payment detected on this Customer Invoice. Please retry.`) |

---

## 4. Defects Discovered & Fixed During Real PostgreSQL Testing

1. **`TRANSACTION_CLOSED` crash on parallel `before` handlers (`srv/handlers/invoices-handler.js`)**:
   - Calling `req.reject(409, ...)` on duplicate `vendorInvoiceRef` aborted the Postgres transaction while sibling `before('CREATE')` handlers (`sequence-helper.js`) were still running in `Promise.all`, throwing `Error: Transaction is rolled back`.
   - **Fix:** Switched duplicate validation to `req.error(409, ...)` so sibling handlers finish cleanly before CAP rolls back and returns `409`.
2. **Missing GSTIN/PAN & Place-of-Supply guards (`srv/handlers/business-partners-handler.js`, `srv/handlers/invoices-handler.js`)**:
   - Added Indian GSTIN & PAN regex validation and `INTRA_STATE` vs `INTER_STATE` tax-split enforcement via `determineSupplyType()`.
3. **Missing `onDeleteSelected` on 3 UI5 list controllers**:
   - Added `onDeleteSelected()` to `CustomerInvoicesList`, `VendorInvoicesList`, and `TimesheetsList` controllers.

---

## 5. Remaining Limitations

- **Live Chrome Browser UI Verification (Layer 3)** was skipped/blocked because `Chrome DevTools MCP` timed out waiting for the "Allow remote debugging?" approval prompt in Chrome. You can log in directly at `http://localhost:4004` (after `CDS_ENV=supabase npx cds serve`) using `TESTERP-2026-ADMIN` / `TestErp@2026!` to inspect all seeded records immediately.
- **GST/TDS Statutory Verification:** All tax/TDS rules in `TaxRules` and `TdsSections` are configurable test fixtures; verify real rates with a qualified Chartered Accountant before production filing.
