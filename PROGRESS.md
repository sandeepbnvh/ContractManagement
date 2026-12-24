# Pilot Readiness v2 Progress (`feat/pilot-v2`)

Branched from `main` @ `ed15176`. **Not merged into `main`.**

## Status Legend
- `done`: Server + UI (where applicable) implemented and verified
- `partial`: Part completed, remaining piece noted honestly
- `not done`: Not yet implemented in this branch
- `blocked`: Waiting on external credential/hosting limitation

## Section A — Broken Flows & Permissions
| # | Task | Status | Notes |
|---|---|---|---|
| 1 | Timesheet `submit`, `approve`, `rejectTimesheet` actions (owner submits, Admin approves/rejects w/ reason) | `done` | Commit `9d81900`. Bound actions on `BillingService.TimesheetHeaders` using `transitionStatus`. Wired in `TimesheetsObjectPage.controller.js`. Test: `pilotv2-01-timesheet-actions.test.js` (2/2 pass). |
| 2 | Lock non-Admin timesheet edits/deletes to `DRAFT` / `REJECTED` only | `done` | Commit `d7f1da8`. Enforced on `TimesheetHeaders` & `Timesheets`. Test: `pilotv2-02-lock-approved-timesheets.test.js` (2/2 pass). |
| 3 | Scope `Projects` in every service (`MasterData`, `Contracting`, `Billing`) | `done` | Commit `607c17d`. Added `registerProjectScoping(srv)` and removed broken `customer_ID` CDS filter. Test: `pilotv2-03-scope-projects.test.js` (2/2 pass). |
| 4 | Hide sell rates from vendors & all cost/sell rates from customers/consultants incl. `$expand`/`$select`/`$filter`/`$orderby` | `done` | Commit `52f079d`. `guardRateQuery` + `after('READ')` redaction on `Consultants`, `ProjectAssignments`, `Projects`. Test: `pilotv2-04-rate-redaction.test.js` (4/4 pass). |
| 5 | RBAC matrix test across all roles & entities; financial records cancelled not deleted | `done` | Commit `2b5c084`. Blocked `DELETE` on non-`DRAFT` `CustomerInvoices`, non-`DRAFT`/`RECEIVED` `VendorInvoices`, or any with `paidAmount > 0` (`409`). Test: `pilotv2-05-rbac-matrix.test.js` (3/3 pass). |

## Section B — Security & Data
| # | Task | Status | Notes |
|---|---|---|---|
| 6 | *(Omitted from prompt)* | `skipped` | Number skipped in user request. |
| 7 | Default company currency to `INR` instead of `USD` | `done` | Commit `6c0a57a`. Updated 10 UI controllers from `"USD"`/`"$"` to `"INR"`/`"₹"`. Documented `COMPANY_CURRENCY=INR` in `.env.example`. |
| 8 | Remove `$top=500` limits that silently drop records | `done` | Commit `add7717`. Removed `$top=500&` from `dashboard.controller.js` and `Reports.controller.js`. |

## Section C — UI Code
| # | Task | Status | Notes |
|---|---|---|---|
| 9 | Replace `fetch()` with ODataModel V2 bindings / `callFunction` where possible | `not done` | Separate `refactor/ui5-cleanup` branch exists (not merged); not yet ported to `feat/pilot-v2`. |
| 10 | Use `JSONModel` only for screen state | `not done` | Pending full UI5 data-binding refactor (Task 9). |
| 11 | Split `BaseController` by responsibility | `not done` | Modules (`apiClient`, `formatter`, `messages`, `workflow`) live on `refactor/ui5-cleanup` branch, not yet ported to `feat/pilot-v2`. |
| 12 | Add Prettier and ESLint; one XML attribute per line | `not done` | Not configured on `feat/pilot-v2`. |
| 13 | Move all text to `i18n` & fix UI5 lint errors | `partial` | Auth/workflow keys exist in `i18n.properties`; full view-by-view extraction and `@ui5/linter` setup remain pending. |

## Section D — Usability
| # | Task | Status | Notes |
|---|---|---|---|
| 14 | Role/status-gated Edit & Delete + Renew & Amend buttons | `done` | Commit `d6afac7`. Applied to `CustomerContractsObjectPage` & `VendorContractsObjectPage`. |
| 15 | Horizon status colors (`TERMINATED`, `SENT`, `PARTIALLY_PAID`, `DRAFT`) & CSS cleanup | `partial` | Commit `204fa70`. Fixed `formatStatusState` mappings; full `!important` / SAP class override cleanup in `style.css` remains pending. |
| 16 | Compact density only on desktop; cozy on touch devices | `done` | Commit `202bbac`. Moved `sapUiSizeCompact` from `App.view.xml` to `Component.js` gated on `Device.system.desktop`. |
| 17 | Group menu into Sales, Purchases, Work, Admin with plain words | `done` | Commit `f50f144`. Grouped `SideNavigation` in `App.view.xml` using `tnt:NavigationListGroup`. |
| 18 | Home screen: expiring contracts, overdue payments, pending approvals | `partial` | Commit `7b1e801`. Added 3 live Action Needed cards on `dashboard.view.xml` / `dashboard.controller.js`. Per-record visual status progress bar remains pending. |
| 19 | Simplify login page & remove unused registration screen | `done` | Commit `2af300b`. Deleted unused `Registrationform.view.xml` and `Registrationform.controller.js`. |
| 20 | Clear actionable messages | `partial` | Auth/workflow/RBAC server errors are clear and actionable; full UI toast/dialog copy audit remains pending. |

## Section E — Pilot Needs
| # | Task | Status | Notes |
|---|---|---|---|
| 21 | Email via SMTP env vars, test invite, show failures & allow retry | `partial` | Local Gmail App Password in `.env` passed `transporter.verify()` (`SMTP VERIFY: OK!`). Admin retry/error handling works. **Note**: Render Free Tier blocks outbound SMTP ports 25/465/587 (`ETIMEDOUT`) — production hosting requires HTTPS email API (e.g., Resend/Brevo) or paid tier. Waiting on user to send a real test invite locally. |
| 22 | Automated DB & attachment backups with tested restore | `not done` | Not implemented yet. |
| 23 | Excel import with preview/row errors & permission-scoped export | `not done` | Not implemented yet. |
| 24 | Fix `npm ci`, high/critical audit, CI runs tests/lint/audit/build | `partial` | `npm ci --dry-run` passes; `0` critical audit findings; `24` high & `25` moderate transitive vulns remain in semver-major `@sap/approuter@24`, `cds-plugin-ui5`, and bundled `@sap/cds-dk` (`tar`, `axios`, `ws`). |
| 25 | SAP BTP approuter allows invited users to reach set/reset password screens | `done` | Updated `app/router/xs-app.json` with `authenticationType: "none"` for `/healthz`, public `/odata/v[24]/auth/(login|forgotPassword|resetPassword|setPassword|acceptInvite)`, and `/contractmanagementui/(.*)` static shell while keeping business OData routes on `xsuaa` + CSRF protection. |
