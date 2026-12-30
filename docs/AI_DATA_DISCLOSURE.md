# ContractIQ Assistant — External AI Data Disclosure

By default, ContractIQ Assistant runs **locally** (`AI_EXTERNAL_LLM_ENABLED` is unset or not `'true'`) using deterministic CAP CQL queries (`cap-cql-live`). **No business data leaves the server by default.**

## Opting In to an External LLM
To enable external LLM responses, the administrator must explicitly set:
```env
AI_EXTERNAL_LLM_ENABLED=true
```
along with one provider key (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`).

## What Leaves the System When Enabled
When `AI_EXTERNAL_LLM_ENABLED=true`, the server sends:
1. The user's current prompt and up to 10 recent conversation turns.
2. A **role-scoped** `contextSnapshot` filtered to what the logged-in user is permitted to access:
   - **Summary counts and currency totals** (separated by currency).
   - **BusinessPartners**: `bpNumber`, `name`, `role`, `status`, `email`, `city`, `country` (never `bankAccountNumber`, `bankRoutingNumber`, `swiftCode`, `taxId`, `pan`, `tan`).
   - **Projects**: `projectCode`, `name`, `customer`, `status`, `startDate`, `endDate`.
   - **Consultants & ProjectAssignments**: `employeeId`, `name`, `designation`, `source`, `vendor`, `billingType`, `status`.
     - `buyRate`, `sellRate`, `customBuyRate`, `customSellRate` are included **only for Admin** and **redacted/omitted for all Consultant and Partner (Customer & Vendor) users**.
   - **Contracts, POs, Invoices, TimesheetHeaders, Timesheets**: scoped to the user's role/company/assignments.

## What Never Leaves the System
- **Internal Notes** (`Notes`) and **Attachments** (`Attachments` / file contents).
- **User credentials, password hashes, tokens, API keys, and bank/tax identifiers** (`pan`, `tan`, `taxId`, `bankAccountNumber`, `bankRoutingNumber`, `swiftCode`).
- **Records outside the caller's ABAC scope** (e.g., other partners' contracts/invoices or unassigned projects).
