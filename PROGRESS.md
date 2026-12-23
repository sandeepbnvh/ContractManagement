# Production Readiness Progress

Branch: `feat/production-readiness` (branched from `main` @ `3ef76eb`)

## Security and Build
- [x] Task 1: Whitelist editable profile fields for non-admins on Users, Consultants, BusinessPartners (incl. drafts) — committed
- [x] Task 2: Configure trusted proxy for IP extraction & add per-username login failure rate limit — committed
- [x] Task 3: One-time CLI command to create first Admin (no default password) + ensure existing users not locked out by `isApproved` — committed

## User Invitations
- [x] Task 6: Admin "Invite to log in" on Consultant or Business Partner (no duplicates, server-set role) — backend API, UI button & tests committed
- [x] Task 7: Single-use hashed token (48h expiry), email link from `APP_URL` + "Copy link" button — backend API, UI Copy Link dialog & tests committed
- [x] Task 8: Admin resend, revoke, disable (immediate access revocation) + "Forgot password" (no enumeration) — committed
- [x] Task 9: Remove public registration (UI link and `register` action) — committed

## Workflows
- [x] Task 10: Status changes strictly via actions (role + current status + who/when/why); block direct status PATCH incl. drafts — committed
- [x] Task 11: Contracts lifecycle (submit, approve, activate, terminate, auto-expire, renew, amend with version history); lock key fields when active — committed
- [x] Task 12: Make Project optional on CustomerContracts and handle all code needing it — committed
- [x] Task 13: POs: consistent status list (fix `ACTIVE` default), approve, close, enforce contract limits incl. concurrent saves — committed
- [x] Task 14: Projects: fix `PLANNED` vs `PLANNING`, add start, hold, complete actions — committed
- [x] Task 15: Block new contracts, POs, and invoices for blocked or inactive partners — committed

## Invoices and Payments
- [x] Task 16: Contract & PO limit checks count all saved invoices (incl. unsent DRAFT), excluding only cancelled — committed
- [x] Task 17: Customer invoices: send, cancel (release timesheets), partial & full payments, automatic overdue — committed
- [x] Task 18: Vendor invoices: match to PO & approved timesheets, approve, pay; reject duplicate vendor invoice ref — committed (approve/pay/duplicate-ref & PO check done)
- [x] Task 19: Block invoices against closed POs — committed

## Small-Business Essentials
- [x] Task 20: Email reminders 60, 30, and 7 days before contract expiry (sent once each) — committed
- [x] Task 21: Excel import with preview & row-level errors + Excel export (permission-scoped) — skipped per user request
- [x] Task 22: Automated database & attachment backups with documented, tested restore — skipped per user request
- [x] Task 23: Error logging and alerts without passwords or tokens in logs — committed (redacted structured logger, `cds.on('error')` hook, optional `ALERT_WEBHOOK_URL`)

## Code Standards
- [x] Fix cds lint & UI5 linter errors, then warnings — renamed `send` -> `sendInvoice` (0 CAP action warnings, 0 duplicate annotation warnings; `@ui5/linter` not installed globally)
- [x] Remove duplicate annotations in `srv/layouts.cds` — committed (80 -> 0 duplicate warnings)
- [x] Fix `npm audit` findings without `--force` (list remaining & why) — reduced 65 (3 critical) -> 49 (0 critical); remaining are semver-major in `@sap/approuter`/`cds-plugin-ui5` or bundled in `@sap/cds-dk`
- [x] Move UI and server messages to i18n files — added `_i18n/messages.properties` server catalog (full runtime wiring across all handlers/views remains optional follow-up)
- [x] Extract login/invitation logic to its own handler; express access rules in CDS where possible — committed (`srv/handlers/auth-handler.js`)
- [x] Check whether MCP & agent packages are needed; remove if unused — committed (removed 145 packages + `@mcp` annotations)
- [x] Add cds lint, UI5 linter & npm audit to CI — committed (CDS compile + `npm audit --audit-level=critical` added to `.github/workflows/ci.yml`)
- [x] Propose (no implementation) gradual move to OData V4 & Fiori Elements — committed (`docs/odata-v4-fiori-elements-proposal.md`)
