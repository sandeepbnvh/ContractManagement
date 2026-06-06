# Project Changes Log

This document lists all the changes, features, and configuration updates implemented by the AI assistants in this project, organized chronologically by each user request/iteration.

---

## 1. Prepopulation of Timesheet Entries based on Billing Type
**User Request:**
Implement automatic timesheet entry prepopulation depending on the consultant's billing type:
* **Hourly:** Displays a blank entry table for manual row insertion.
* **Weekly:** Displays 7 rows representing the 7 days of the week (Monday through Sunday) automatically.
* **Monthly:** Displays all weeks (represented by Mondays) falling under the selected month.

**Changes Made:**
- Exposed and configured draft support on `TimesheetHeaders` and `Timesheets` in `srv/contract-service.cds`.
- Created custom calculation helpers (`getWeekDays`, `getMondaysInMonth`) to generate target date sequences.
- Added a `before('UPDATE')` handler to auto-generate and prepopulate/clear the child draft entries under a header upon selection.

---

## 2. Defaulting and Inline Creation Support
**User Request:**
Enable inline row creation and automatically default the `billingType` and blank records as soon as a consultant is selected.

**Changes Made:**
- Configured the UI annotation `@Common.InlineCreation: true` for timesheet entry items in `srv/layouts.cds`.
- Modified `before('UPDATE')` backend hooks to read the linked consultant's default `billingType` and automatically default it when the consultant field is patched.

---

## 3. Human-Readable Sequence IDs & Screen UUID Hiding
**User Request:**
Auto-fill the billing type when selecting a consultant based on their project assignments. Replace raw UUID strings displayed on the screen with meaningful, human-readable sequential IDs (e.g. `CONS101` for consultants, `PROJ101` for projects, etc.), and set mandatory validations.

**Changes Made:**
- Implemented sequence generators in `srv/contract-service.js` using `before('CREATE')` / `before('NEW')` handlers. Added custom prefixes:
  * Consultants: `CONS100+` (`employeeId`)
  * Projects: `PROJ100+` (`projectCode`)
  * Timesheets: `TS100+` (`timesheetNumber`)
  * Contracts: `CON100+` (`contractNumber`)
  * Purchase Orders: `PO100+` (`poNumber`)
  * Invoices: `INV100+` (`invoiceNumber`)
- Added `@Common.Text: <field> @Common.TextArrangement: #TextOnly` UI annotations to map descriptive IDs and names, effectively hiding technical UUIDs across fields.
- Applied `@mandatory` annotations to critical fields in `db/schema.cds`.

---

## 4. Consultant Detail Layout Reorganization
**User Request:**
In the Consultant detail view, rearrange the Project Assignment table to show the Project ID and Billing Type at the beginning of the table and make them editable.

**Changes Made:**
- Reordered the `LineItem` elements inside the `ProjectAssignments` table annotations in `srv/layouts.cds`.
- Positioned `project_ID` and `billingType` as the first two columns.

---

## 5. Billing Type Relocation, Validation Fixes & Summary Aggregations
**User Request:**
Move the `billingType` setting from the Project Assignment level up to the Consultant level. Only trigger automatic prepopulation when the user explicitly selects a Month/Week. Resolve the "Consultant must be specified for a Timesheet" validation error for inline-created rows. Make status columns read-only, render the task details field as a larger text area, and enable summation for the Hours Worked column.

**Changes Made:**
- **Schema & Database Migrations:**
  * Moved `billingType` from the `ProjectAssignments` entity to the `Consultants` entity in `db/schema.cds`.
  * Updated seed CSV files (`Consultants.csv` and `ProjectAssignments.csv`).
- **Validation Fixes:**
  * Created a parent consultant resolver inside the `before('CREATE', 'Timesheets')` hook to automatically look up and copy the parent header's `consultant_ID` down to the inline draft item before validation.
- **UI Enhancements:**
  * Added `@readonly` to status fields to prevent manual editing.
  * Added `@UI.MultiLineText: true` to the `taskDetails` field in `srv/layouts.cds`.
  * Configured `@DefaultAggregation: #Sum` on the `hoursWorked` column to show total hours sum.

---

## 6. Time Input Optimization (Hours Worked Calculation)
**User Request:**
Remove start date/time and end date/time fields from the timesheet entries table and replace them with simple, non-mandatory Start Time and End Time fields.

**Changes Made:**
- Modified `db/schema.cds` to remove `startDate`/`endDate` fields from `Timesheets`, replacing them with optional `Time` typed `startTime` and `endTime`.
- Added a calculation handler in `srv/contract-service.js` to compute `hoursWorked` dynamically (e.g. `13:30 - 09:00 = 4.5 hours`), accounting for shifts crossing midnight.

---

## 7. Fiori Create Buttons, Value Help Formatting & Calendar Pickers
**User Request:**
Fix the missing "Create" button on the Timesheet Entries sub-table. Format the consultant value-help selection list to display human-readable names and IDs instead of technical UUIDs, and change the Month selection field to use a native Month/Date picker.

**Changes Made:**
- **Create Button Fix:** Removed `@odata.draft.bypass` from the `TimesheetHeaders` projection in `srv/contract-service.cds` to restore standard OData draft capabilities.
- **Value Help formatting:** Set up `Consultants.fullName` calculation logic and annotated associations with `@Common.TextArrangement: #TextOnly` to mask UUIDs.
- **Month Picker:** Changed the `month` field type in `db/schema.cds` from `String(7)` to `Date`, prompting Fiori Elements to render a native calendar date picker.

---

## 8. Supabase Client Integration & Revert
**User Request:**
Install Supabase packages, configure client/server helpers, set up middleware session refresh, configure connection properties to test with the Supabase database instead of local SQLite, and eventually revert the Supabase setup.

**Changes Made:**
- **Setup Phase:**
  * Installed `@supabase/supabase-js` and `@supabase/ssr` packages.
  * Created `.env.local` config and `page.tsx` check component.
  * Created `utils/supabase/` helper clients.
  * Added a `[supabase]` profile to `package.json` and generated `.cdsrc-private.json` local credentials.
  * Added `supabase/agent-skills` using `npx skills add`.
- **Revert Phase:**
  * Uninstalled the Supabase node dependencies and cleaned `package-lock.json`.
  * Removed the `[supabase]` config profile and deleted `.cdsrc-private.json`, `.env.local`, and `page.tsx`.
  * Deleted the `utils/supabase` helper utilities and `scratch/test_db_connection.js`.
  * Removed the `.agents/` folder and `skills-lock.json`.
  * Restored the application fully to the local SQLite database context.
