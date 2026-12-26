# Test Data Catalog (`scripts/test-data/`)

## 1. Naming Convention & Isolation
- **Prefix:** `TESTERP-2026` on all seeded business numbers, codes, names, and usernames.
- **Manifest:** All generated UUIDs are recorded in `scripts/test-data/.manifest.json`.
- **Preservation Guarantee:** `cleanup.js` deletes **only** manifest-tracked IDs (and `Users` matching `TESTERP-2026%`) in strict reverse foreign-key order. Pre-existing user records are never modified or deleted.
- **Production Guard:** `scripts/test-data/lib/env-guard.js` hard-aborts if `NODE_ENV=production` or `CDS_ENV=production`.

## 2. Test Users (`TESTERP-2026-*`)

| Username | Role | Linked Entity | Password Env Override |
|---|---|---|---|
| `TESTERP-2026-ADMIN` | `ADMIN` | — | `TESTERP_PASSWORD` (default `TestErp@2026!`) |
| `TESTERP-2026-CONSULTANT` | `CONSULTANT` | `TESTERP-2026-EMP-01` | `TESTERP_PASSWORD` |
| `TESTERP-2026-CUSTOMER` | `PARTNER` | `TESTERP-2026-CUST-01` | `TESTERP_PASSWORD` |
| `TESTERP-2026-VENDOR` | `PARTNER` | `TESTERP-2026-VEND-01` | `TESTERP_PASSWORD` |

## 3. Master & Tax Data Seeded (`seed.js`)

| Entity | Seeded Count | Highlights |
|---|---|---|
| `TaxCodes` | 6 | `TESTERP-2026-GST18`, `GST12`, `GST5`, `EXEMPT`, `NIL`, `NONGST` |
| `HsnSacCodes` | 2 | `998313-T`, `998314-T` |
| `TaxRules` | 5 | Historical `2024-01-01..2025-03-31` (6%+6%) + current `5%/12%/18%` intra/inter-state |
| `TdsSections` | 3 | `194J-T` (10%, no-PAN 20%), `194C-T` Individual (1%) & Company (2%) |
| `ExchangeRates` | 1 | `USD -> INR` (`84.50` on `2026-04-01`) |
| `BusinessPartners` (Customers) | 5 | `29` KA, `27` MH, `33` TN, `07` DL (Unregistered), `24` GJ (fictional GSTIN/PANs) |
| `BusinessPartners` (Vendors) | 5 | `29` KA (`194J`), `27` MH (`194C` Co), `36` TS (`194C` Ind), `09` UP (no PAN), `29` KA (Lower Cert 2%) |
| `Consultants` | 15 | `TESTERP-2026-EMP-01..15` (Active, Bench, Inactive; Internal & External) |
| `Projects` | 10 | `TESTERP-2026-PRJ-01..10` (`ACTIVE`, `COMPLETED`, `ON_HOLD`, `PLANNING`) |
| `CustomerContracts` / `VendorContracts` | 5 + 5 | `ACTIVE`, `DRAFT`, `SUBMITTED`, expiring within 30d, `EXPIRED`, `TERMINATED` + `ContractVersions` |
| `CustomerPOs` / `VendorPOs` | 5 + 5 | `APPROVED`, `DRAFT`, `CLOSED` |
| `TimesheetHeaders` / `Timesheets` | 10 / 50 | `APPROVED`, `SUBMITTED`, `DRAFT`, `REJECTED` |
| `CustomerInvoices` | 20 | `PAID`, `PARTIALLY_PAID`, `SENT`, `OVERDUE`, `DRAFT`, `CANCELLED`, `CREDIT_NOTE`, `DEBIT_NOTE`, KA→KA, KA→MH, B2C, 5/12/18%, Exempt, Nil, Non-GST, RCM, Inclusive, Rounding, Historical |
| `VendorInvoices` | 15 | `PAID`, `PARTIALLY_PAID`, `APPROVED`, `RECEIVED`, GST + TDS `194J`/`194C`/below-threshold/no-PAN/lower-cert |
| `Payments` | 18+ | `POSTED` partial/full receipts & vendor settlements + `REVERSED` / reversing negative pair |

## 4. Commands

```bash
# Seed (idempotent)
CDS_ENV=supabase npm run test:data:seed

# Run End-to-End Scenarios A–J through CAP OData v4 APIs
CDS_ENV=supabase npm run test:data:scenarios

# Verify DB counts & invoice balances
CDS_ENV=supabase npm run test:data:verify

# Safely remove ONLY TESTERP-2026 records
CDS_ENV=supabase npm run test:data:cleanup

# Clean + re-seed
CDS_ENV=supabase npm run test:data:reset
```
