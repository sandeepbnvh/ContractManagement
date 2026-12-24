# Pilot Readiness Progress (`feat/pilot-readiness`)

Branched from `main` @ `1b459cb`. **Not merged into `main`.**

## Status Legend
- `done`: Server + UI (where applicable) implemented and tested
- `partial`: Server or UI complete, remaining piece noted
- `not done`: Not yet implemented
- `blocked`: Waiting on external dependency/credential

## Tasks
| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Set Password & Reset Password screens + expired/used link messages | `done` | `SetPassword` / `ResetPassword` views, controllers, routes, distinct expired vs used errors, tested (`pilot01`) |
| 2 | Real email via `nodemailer` + TLS + prod fail-fast + `.env.example` | `partial` | `nodemailer` w/ mandatory TLS + prod fail-fast + `.env.example` done (`pilot02`); Admin retry/error banner on SMTP failure works via Resend/Copy Link, Gmail SMTP in `.env` returned `534-5.7.9` (needs Google App Password) |
| 3 | Make contracts without a project billable end-to-end | `done` | `project` optional on `CustomerInvoices` & `CustomerInvoiceItems`, tested (`pilot03`) |
| 4 | Block DELETE on submitted contracts or contracts with POs/invoices/payments | `done` | Strict `before('DELETE')` guard for Customer & Vendor contracts, tested (`pilot04`) |
| 5 | Tests: contract/PO limits, concurrent saves, partial payments, cancel release, mixed currencies | `done` | Found & fixed real concurrent draft PO-limit race condition (`pilot05`) |
| 6 | Daily scheduled jobs (expiry, 60/30/7 reminders, overdue), idempotent, TZ-aware, mark sent after email | `done` | `daily-jobs.js` + `BUSINESS_TIMEZONE`, fixed reminder mark-after-send bug (`pilot06`) |
| 7 | UI buttons for every workflow action (role+status gated, confirm + reason) | `done` | Added to Customer/Vendor Contracts, Projects, Customer/Vendor Invoices via shared `BaseController.runWorkflowAction` |
| 8 | Admin invite, resend, revoke, disable controls | `done` | Invite/Copy Link on Consultant & BP pages; Resend/Revoke/Disable/Enable on `UsersObjectPage` |
| 9 | Replace deprecated UI5 controls, move text to i18n, check mobile screens | `partial` | Zero `sap.ui.commons`/`jQuery.sap`/`getCore()` globals; auth/workflow keys added to `i18n.properties`; full view-by-view string extraction & manual mobile device pass pending |
| 10 | Excel import with preview/row errors & permission-scoped export | `not done` | Not implemented in this round |
| 11 | Automated DB & attachment backups + tested restore | `not done` | Not implemented in this round |
| 12 | Health check (`/healthz`), error alerts, deploy & rollback runbook | `done` | DB-verified `/healthz` (`pilot12`), redacted logger + `ALERT_WEBHOOK_URL`, `docs/DEPLOY_AND_ROLLBACK.md` |
| 13 | Fix `npm ci`, high/critical audit, CDS & UI5 lint in CI | `partial` | `npm ci`, `cds compile`, `npm audit --audit-level=critical` pass (0 critical); 24 high transitive vulns remain in semver-major `@sap/approuter` / `cds-plugin-ui5` / bundled `@sap/cds-dk`; `@ui5/linter` not installed |
| 14 | End-to-end test: invite → set password → contract → PO → timesheet → invoice → payment → outsider refused | `done` | Full E2E test passes (`pilot14`) |
| 15 | Short user guide for Admin, Consultant, Partner | `done` | `docs/USER_GUIDE.md` |
