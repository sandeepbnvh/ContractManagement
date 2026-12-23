# Gradual Migration Proposal: OData V2 → Pure OData V4 & Fiori Elements

> Proposal only — no runtime changes made.

## Current State
- Backend exposes **OData V4** services via CAP (`@sap/cds` v10) with `@cap-js-community/odata-v2-adapter` providing V2 compatibility.
- UI (`app/contractmanagement_ui`) uses a mix of:
  - **V2 SmartControls** (`SmartTable`, `SmartForm`, `SmartField`) on master/contract/invoice views.
  - **Pure OData V4** (`TimesheetsObjectPage`) with `sap.m.Table` and `SimpleForm`.
- Annotations in `srv/layouts.cds` and `srv/labels.cds` are already structured for Fiori Elements (`UI.SelectionFields`, `UI.LineItem`, `UI.Facets`, `UI.HeaderInfo`, `Common.ValueList`).

## Recommended Phased Plan

### Phase 1: Standardize Annotations & V4 Metadata (1–2 days)
- Duplicate `@Common.Text`/`@Common.TextArrangement` warnings in `srv/layouts.cds` are already reduced to 0.
- Add `@UI.Criticality` and `@Core.OperationAvailable` annotations for the new workflow actions (`submit`, `approve`, `activate`, `terminate`, `sendInvoice`, `cancel`, `pay`, `start`, `hold`, `complete`).
- Verify every entity exposes clean `$metadata` on V4 endpoints.

### Phase 2: Migrate Read-Heavy List Views First (1 week)
- Convert `AuditLogsList`, `ProjectsList`, and `BusinessPartnersList` to **Fiori Elements V4 List Report** (`sap.fe.templates.ListReport`).
- Benefit: instant built-in filtering, variant management, Excel export, and zero custom SmartTable boilerplate.

### Phase 3: Migrate Master Data & Contract Object Pages (1–2 weeks)
- Migrate `Consultants`, `BusinessPartners`, `Projects`, `CustomerContracts`, and `VendorContracts` to **Fiori Elements V4 Object Page** (`sap.fe.templates.ObjectPage`) backed by the existing CAP draft-enabled V4 services.
- Keep `Login`, `dashboard`, `Reports`, and `AiCopilot` as freestyle SAPUI5 views inside the same Flexible Column Layout / shell.

### Phase 4: Migrate Billing & Timesheets, Retire V2 Adapter (1 week)
- Migrate `CustomerInvoices`, `VendorInvoices`, and `TimesheetHeaders` (already V4!).
- Remove `@cap-js-community/odata-v2-adapter` from `package.json` once no view uses `sap.ui.model.odata.v2.ODataModel`.
- Run full E2E regression tests + production build.

## Risks & Mitigations
- **Custom dialogs (Invite/Copy Link)**: Keep as lightweight Fiori Elements controller extensions (`sap.fe.core.ExtensionAPI`).
- **Draft behavior differences**: V4 drafts use boolean `IsActiveEntity=true|false` without `guid'...'` literals — test every navigation route during each phase.
- **Zero big-bang rewrite**: V2 and V4 views coexist safely under separate routes/models while migrating one module at a time.
