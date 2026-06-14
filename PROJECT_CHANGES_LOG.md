# Project Technical Specification & Architecture Log

This document serves as the comprehensive Technical Specification for the backend architecture, detailing all database entities, property constraints, relationship mappings (associations and compositions), and the core logic flow of the CAP services.

---

## 1. Database Schema & Data Models

### 1.1 Master Data Entities

#### `Users`
* **Purpose**: Manages authenticated logins and links credentials to roles and master data entities.
* **Fields**:
  * `ID`: `UUID` (Primary Key, auto-generated)
  * `username`: `String(100)` (Unique username)
  * `password`: `String(100)` (Hashed/plain password)
  * `email`: `String(255)` (Email address)
  * `userType_code`: `String(20)` (Foreign key to `UserTypes`)
  * `profilePic`: `LargeBinary` (Profile picture stream)
  * `profilePicMimeType`: `String(100)` (Media mime type)
  * `profilePicFileName`: `String(255)` (Image filename)
* **Associations**:
  * `userType`: `Association to UserTypes` (ADMIN, CONSULTANT, PARTNER, VENDOR)
  * `consultant`: `Association to Consultants` (Optional link to Consultant profile)
  * `businessPartner`: `Association to BusinessPartners` (Optional link to Business Partner profile)

#### `Consultants`
* **Purpose**: Represents internal and external workforce resources.
* **Fields**:
  * `ID`: `UUID` (Primary Key, auto-generated)
  * `firstName`: `String(100)` (Mandatory)
  * `lastName`: `String(100)` (Mandatory)
  * `fullName`: `String(201)` (Auto-computed: `employeeId - firstName lastName`)
  * `email`: `String(255)` (Mandatory)
  * `phone`: `String(20)`
  * `dateOfBirth`: `Date`
  * `employeeId`: `String(50)` (Auto-sequenced: `CONS100+`)
  * `billingType`: `String(20)` (Mandatory: `HOURLY`, `WEEKLY`, `MONTHLY`)
  * `designation`: `String(100)`
  * `dateOfJoining`: `Date`
  * `source_code`: `String(20)` (Default: `'INTERNAL'`, values: `INTERNAL`, `EXTERNAL_VENDOR`)
  * `status_code`: `String(20)` (Default: `'ACTIVE'`)
  * `buyRate`: `Decimal(15, 2)` (Internal cost rate)
  * `sellRate`: `Decimal(15, 2)` (Base client charge rate)
  * **Sensitive Payment Fields (GDPR redacts these for non-owners/non-admins)**:
    * `bankName`: `String(150)`
    * `bankAccountNumber`: `String(50)` (Annotated `@PersonalData.IsPotentiallySensitive`)
    * `bankRoutingNumber`: `String(50)` (Annotated `@PersonalData.IsPotentiallySensitive`)
    * `swiftCode`: `String(20)` (Annotated `@PersonalData.IsPotentiallySensitive`)
* **Associations / Compositions**:
  * `status`: `Association to ConsultantStatuses`
  * `vendor`: `Association to BusinessPartners` (Required if `source = EXTERNAL_VENDOR`)
  * `currency`: `Currency`
  * `country`: `Country`
  * `assignments`: `Composition of many ProjectAssignments` (One-to-many list of project roles)

#### `ProjectAssignments`
* **Purpose**: Maps consultants to specific projects with validity ranges and rate overrides.
* **Fields**:
  * `ID`: `UUID` (Primary Key, auto-generated)
  * `startDate`: `Date` (Mandatory)
  * `endDate`: `Date` (Mandatory)
  * `customSellRate`: `Decimal(15, 2)` (Overrides base consultant sell rate)
  * `customBuyRate`: `Decimal(15, 2)` (Overrides base consultant buy rate)
* **Associations**:
  * `consultant`: `Association to Consultants` (Mandatory parent)
  * `project`: `Association to Projects` (Mandatory)
  * `currency`: `Currency`

#### `Projects`
* **Purpose**: Represents delivery projects managed by the company.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `projectCode`: `String(50)` (Auto-sequenced: `PROJ100+`)
  * `name`: `String(200)` (Mandatory)
  * `description`: `String(1000)`
  * `startDate`: `Date` (Mandatory)
  * `endDate`: `Date` (Mandatory)
  * `status_code`: `String(20)` (Default: `'PLANNED'`)
* **Associations**:
  * `customer`: `Association to BusinessPartners` (Mandatory Customer BP link)
  * `status`: `Association to ProjectStatuses`

#### `BusinessPartners`
* **Purpose**: Stores records of clients (customers) and sub-contracting agencies (vendors).
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `bpNumber`: `String(50)` (Auto-sequenced)
  * `name`: `String(255)` (Mandatory)
  * `legalName`: `String(255)`
  * `roleType_code`: `String(20)` (Mandatory: `CUSTOMER`, `VENDOR`, `BOTH`)
  * `taxId`: `String(50)` (Annotated `@PersonalData.IsPotentiallySensitive`)
  * `email`: `String(255)`
  * `phone`: `String(50)`
  * `website`: `String(255)`
  * `status_code`: `String(20)` (Default: `'ACTIVE'`)
  * **Sensitive Payment Fields**:
    * `bankName`: `String(150)`
    * `bankAccountNumber`: `String(50)` (GDPR sensitive)
    * `bankRoutingNumber`: `String(50)` (GDPR sensitive)
    * `swiftCode`: `String(20)` (GDPR sensitive)
* **Associations**:
  * `roleType`: `Association to BusinessPartnerRoles`
  * `status`: `Association to BusinessPartnerStatuses`

---

### 1.2 Operational Transactions

#### `TimesheetHeaders`
* **Purpose**: Standard draft-enabled header grouping individual timesheet entries.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `timesheetNumber`: `String(50)` (Auto-sequenced: `TS100+`)
  * `billingType`: `String(20)` (Mandatory: `HOURLY`, `WEEKLY`, `MONTHLY`)
  * `month`: `Date` (Selection of any date inside the target month; triggers monthly generator)
  * `week`: `Date` (Start date of the week; triggers weekly generator)
  * `status_code`: `String(20)` (Default: `'DRAFT'`)
* **Associations / Compositions**:
  * `consultant`: `Association to Consultants` (Mandatory)
  * `status`: `Association to TimesheetStatuses`
  * `items`: `Composition of many Timesheets` (Child timesheet rows)

#### `Timesheets` (Entries)
* **Purpose**: Individual hours worked on a specific day against a project.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `date`: `Date` (Mandatory)
  * `startTime`: `Time` (Optional start time)
  * `endTime`: `Time` (Optional end time)
  * `hoursWorked`: `Decimal(4, 2)` (Mandatory, auto-computed or manually set)
  * `description`: `String(500)`
  * `taskDetails`: `String(2000)` (Mandatory text details)
  * `status_code`: `String(20)` (Default: `'DRAFT'`)
  * `type_code`: `String(20)` (Inherited from header `billingType`)
* **Associations**:
  * `header`: `Association to TimesheetHeaders` (Parent composition link)
  * `consultant`: `Association to Consultants` (Mandatory)
  * `project`: `Association to Projects` (Mandatory)
  * `customerInvoiceItem`: `Association to CustomerInvoiceItems` (Linked when billed to client at item level)
  * `vendorInvoiceItem`: `Association to VendorInvoiceItems` (Linked when cost is settled to vendor at item level)
  * `customerInvoice`: `Association to CustomerInvoices` (Helper header backlink)
  * `vendorInvoice`: `Association to VendorInvoices` (Helper header backlink)
  * `status`: `Association to TimesheetStatuses`
  * `type`: `Association to TimesheetTypes`

#### `CustomerContracts` (Sell-Side)
* **Purpose**: Legal and financial framework with a customer client.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `contractNumber`: `String(100)` (Auto-sequenced: `CON-CUST-100+`)
  * `description`: `String(500)`
  * `startDate`: `Date` (Mandatory)
  * `endDate`: `Date` (Mandatory)
  * `totalValue`: `Decimal(15, 2)` (Mandatory, contract budget limit)
  * `status_code`: `String(20)` (Default: `'DRAFT'`)
* **Associations / Compositions**:
  * `customer`: `Association to BusinessPartners` (Mandatory)
  * `project`: `Association to Projects` (Mandatory)
  * `currency`: `Currency`
  * `status`: `Association to ContractStatuses`
  * `items`: `Composition of many CustomerContractItems` (Scope line items)
  * `customerPOs`: `Composition of many CustomerPOs` (Linked purchase orders)

#### `CustomerContractItems`
* **Purpose**: Represents specific scope line items of the Customer Contract.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `itemNumber`: `String(10)` (Item sequence number, e.g. '10', '20')
  * `description`: `String(255)`
  * `billingModel`: `String(20)` (Mandatory billing type: `TIME_MATERIAL`, `FIXED_PRICE`, `MILESTONE`)
  * `targetValue`: `Decimal(15, 2)` (Financial cap allocated for this scope item)
* **Associations**:
  * `contract`: `Association to CustomerContracts` (Parent contract)
  * `currency`: `Currency`

#### `CustomerPOs`
* **Purpose**: Tracks customer-issued purchase orders to draw down contract value.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `poNumber`: `String(100)` (Mandatory, provided externally by client)
  * `date`: `Date` (Mandatory)
  * `status_code`: `String(20)` (Default: `'ACTIVE'`)
* **Associations / Compositions**:
  * `customerContract`: `Association to CustomerContracts` (Parent contract)
  * `status`: `Association to POStatuses`
  * `items`: `Composition of many CustomerPOItems` (PO allocation line items)

#### `CustomerPOItems`
* **Purpose**: Represents a specific funding allocation line item mapped to a contract item.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `itemNumber`: `String(10)`
  * `allocatedAmount`: `Decimal(15, 2)` (Mandatory allocated funds amount)
* **Associations**:
  * `po`: `Association to CustomerPOs` (Parent PO)
  * `contractItem`: `Association to CustomerContractItems` (Mandatory contract item linked)
  * `currency`: `Currency`

#### `VendorContracts` (Buy-Side)
* **Purpose**: Legal and financial framework with sub-contracting agencies supplying consultants.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `contractNumber`: `String(100)` (Auto-sequenced: `CON-VEND-100+`)
  * `description`: `String(500)`
  * `startDate`: `Date` (Mandatory)
  * `endDate`: `Date` (Mandatory)
  * `valueLimit`: `Decimal(15, 2)` (Max financial liability limit)
  * `status_code`: `String(20)` (Default: `'DRAFT'`)
* **Associations / Compositions**:
  * `vendor`: `Association to BusinessPartners` (Mandatory)
  * `project`: `Association to Projects` (Optional link to specific project)
  * `currency`: `Currency`
  * `status`: `Association to ContractStatuses`
  * `items`: `Composition of many VendorContractItems` (Scope line items)
  * `vendorPOs`: `Composition of many VendorPOs` (Linked purchase orders)

#### `VendorContractItems`
* **Purpose**: Represents specific scope line items of the Vendor Contract.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `itemNumber`: `String(10)`
  * `description`: `String(255)`
  * `targetValue`: `Decimal(15, 2)` (Cap allocated for this vendor scope item)
* **Associations**:
  * `contract`: `Association to VendorContracts` (Parent contract)
  * `currency`: `Currency`

#### `VendorPOs`
* **Purpose**: Internally-issued purchase orders drawing down vendor contract limits.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `poNumber`: `String(100)` (Auto-sequenced: `VPO-100+`)
  * `date`: `Date`
  * `status_code`: `String(20)` (Default: `'DRAFT'`)
* **Associations / Compositions**:
  * `vendorContract`: `Association to VendorContracts` (Parent contract)
  * `status`: `Association to POStatuses`
  * `items`: `Composition of many VendorPOItems` (VPO line items)

#### `VendorPOItems`
* **Purpose**: Represents specific line items issued against a VendorContractItem for a project.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `itemNumber`: `String(10)`
  * `orderedAmount`: `Decimal(15, 2)` (Mandatory ordered funding amount)
  * `poType_code`: `String(20)` (Mandatory PO type: `FIXED_PRICE`, `TIME_MATERIAL`, `MILESTONE`)
* **Associations**:
  * `po`: `Association to VendorPOs` (Parent PO)
  * `project`: `Association to Projects` (Mandatory delivery project link)
  * `vendorContractItem`: `Association to VendorContractItems` (Mandatory contract item linked)
  * `poType`: `Association to POTypes`
  * `currency`: `Currency`

#### `CustomerInvoices` (Accounts Receivable)
* **Purpose**: Billed hours and services sent to customers based on approved timesheets.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `invoiceNumber`: `String(100)` (Auto-sequenced: `IVC-100+`)
  * `billingPeriodStart`: `Date`
  * `billingPeriodEnd`: `Date`
  * `totalAmount`: `Decimal(15, 2)` (Mandatory, auto-aggregated from timesheet items)
  * `taxAmount`: `Decimal(15, 2)`
  * `dueDate`: `Date` (Mandatory)
  * `status_code`: `String(20)` (Default: `'DRAFT'`)
* **Associations / Compositions**:
  * `customer`: `Association to BusinessPartners` (Mandatory)
  * `project`: `Association to Projects` (Mandatory)
  * `customerContract`: `Association to CustomerContracts` (Mandatory)
  * `customerPO`: `Association to CustomerPOs` (Optional balance drawdown link)
  * `currency`: `Currency`
  * `status`: `Association to InvoiceStatuses`
  * `items`: `Composition of many CustomerInvoiceItems` (Invoice line items)

#### `CustomerInvoiceItems`
* **Purpose**: Represents specific line items of a Customer Invoice.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `itemNumber`: `String(10)`
  * `description`: `String(255)`
  * `quantity`: `Decimal(10, 2)` (Billed hours)
  * `rate`: `Decimal(15, 2)` (Consultant sell rate)
  * `amount`: `Decimal(15, 2)` (Line total: `quantity * rate`)
* **Associations**:
  * `invoice`: `Association to CustomerInvoices` (Parent invoice)
  * `project`: `Association to Projects` (Mandatory)
  * `customerContractItem`: `Association to CustomerContractItems` (Mandatory scope item link)
  * `customerPOItem`: `Association to CustomerPOItems` (Optional)

#### `VendorInvoices` (Accounts Payable)
* **Purpose**: Submitted invoices received from vendor agencies.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `vendorInvoiceRef`: `String(100)` (External invoice reference ID)
  * `invoiceNumber`: `String(100)` (Auto-sequenced: `VIN-100+`)
  * `totalAmount`: `Decimal(15, 2)` (Mandatory)
  * `taxAmount`: `Decimal(15, 2)`
  * `receivedDate`: `Date`
  * `dueDate`: `Date`
  * `status_code`: `String(20)` (Default: `'RECEIVED'`)
* **Associations / Compositions**:
  * `vendor`: `Association to BusinessPartners` (Mandatory)
  * `vendorContract`: `Association to VendorContracts` (Mandatory)
  * `vendorPO`: `Association to VendorPOs` (Mandatory PO headroom link)
  * `currency`: `Currency`
  * `status`: `Association to InvoiceStatuses`
  * `items`: `Composition of many VendorInvoiceItems` (Invoice line items)

#### `VendorInvoiceItems`
* **Purpose**: Represents specific line items of a Vendor Invoice.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `itemNumber`: `String(10)`
  * `description`: `String(255)`
  * `amount`: `Decimal(15, 2)` (Line total amount)
* **Associations**:
  * `invoice`: `Association to VendorInvoices` (Parent invoice)
  * `vendorPOItem`: `Association to VendorPOItems` (Mandatory purchase order item link)
  * `status`: `Association to InvoiceStatuses`

---

### 1.3 Poly-morphic System Extensions

#### `Notes`
* **Purpose**: Text-based comments attachable to any entity via polymorphic mapping.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `refId`: `UUID` (Maps to the parent entity `ID`)
  * `refType`: `String(100)` (Maps to target entity name, e.g. `'Consultants'`)
  * `title`: `String(255)`
  * `content`: `String(5000)`
  * `author`: `String(100)`

#### `Attachments`
* **Purpose**: File attachments attachable to any entity via polymorphic mapping.
* **Fields**:
  * `ID`: `UUID` (Primary Key)
  * `refId`: `UUID` (Maps to parent entity `ID`)
  * `refType`: `String(100)` (Maps to target entity name)
  * `content`: `LargeBinary` (Binary stream content)
  * `mimeType`: `String(100)` (Annotated `@Core.IsMediaType`)
  * `fileName`: `String(255)`
  * `size`: `Integer`
  * `uploadedBy`: `String(100)`
  * `uploadedOn`: `DateTime`

---

## 2. Object Linkage Map (Associations & Compositions)

The relational integrity of the application models is represented by the following entity graph:

```mermaid
classDiagram
    class BusinessPartners {
        UUID ID
        String bpNumber
        String name
        String roleType_code
    }
    class Consultants {
        UUID ID
        String employeeId
        String fullName
        String billingType
    }
    class ProjectAssignments {
        UUID ID
        Date startDate
        Date endDate
        Decimal customSellRate
        Decimal customBuyRate
    }
    class Projects {
        UUID ID
        String projectCode
        String name
    }
    class TimesheetHeaders {
        UUID ID
        String timesheetNumber
        String billingType
        Date week
        Date month
    }
    class Timesheets {
        UUID ID
        Date date
        Decimal hoursWorked
    }
    class CustomerContracts {
        UUID ID
        String contractNumber
        Decimal totalValue
    }
    class CustomerPOs {
        UUID ID
        String poNumber
        Decimal allocatedAmount
    }
    class VendorContracts {
        UUID ID
        String contractNumber
        Decimal valueLimit
    }
    class VendorPOs {
        UUID ID
        String poNumber
        Decimal orderedAmount
    }
    class CustomerInvoices {
        UUID ID
        String invoiceNumber
        Decimal totalAmount
    }
    class VendorInvoices {
        UUID ID
        String invoiceNumber
        Decimal totalAmount
    }

    Consultants "1" *-- "many" ProjectAssignments : Compositions
    Projects "1" <-- "many" ProjectAssignments : Project_ID
    BusinessPartners "1" <-- "many" Projects : Customer_ID
    BusinessPartners "1" <-- "many" Consultants : Vendor_ID (if External)

    TimesheetHeaders "1" *-- "many" Timesheets : Compositions (items)
    Consultants "1" <-- "many" TimesheetHeaders : Consultant_ID
    Projects "1" <-- "many" Timesheets : Project_ID

    CustomerContracts "1" *-- "many" CustomerPOs : Compositions
    CustomerContracts "1" <-- "many" CustomerInvoices : Contract_ID
    BusinessPartners "1" <-- "many" CustomerContracts : Customer_ID
    Projects "1" <-- "many" CustomerContracts : Project_ID
    CustomerPOs "1" <-- "many" CustomerInvoices : PO_ID

    VendorContracts "1" *-- "many" VendorPOs : Compositions
    VendorContracts "1" <-- "many" VendorInvoices : Contract_ID
    BusinessPartners "1" <-- "many" VendorContracts : Vendor_ID
    Projects "1" <-- "many" VendorContracts : Project_ID (optional)
    VendorPOs "1" <-- "many" VendorInvoices : PO_ID
    
    CustomerInvoices "1" <-- "many" Timesheets : CustomerInvoice_ID (Billed Link)
    VendorInvoices "1" <-- "many" Timesheets : VendorInvoice_ID (Settled Link)
```

### Polymorphic Attachments Configuration:
`Notes` and `Attachments` link back to their parents via schema extensions matching the parent's `ID` with `Notes.refId`/`Attachments.refId` and filtering where `Notes.refType`/`Attachments.refType` matches the target entity set name (e.g. `'BusinessPartners'`, `'Consultants'`, `'Projects'`, `'CustomerContracts'`, `'VendorContracts'`).

---

## 3. Application Logic Flow & Backend Hooks

### 3.1 Uniqueness & Autosequence Generator (`sequence-helper.js`)
* **Hook**: Registered on `before(['CREATE', 'NEW'], ...)` for all master and transactional entities.
* **Logic Flow**:
  1. Checks if the designated field (e.g. `employeeId`, `contractNumber`) already has a value.
  2. If empty, queries the database, executing `SELECT` on both the **active** table and the **draft** table of the target entity.
  3. Scans all records starting with the entity's prefix (e.g. `CONS` for Consultants, `VPO-` for Vendor POs) and extracts the maximum integer value after the prefix.
  4. Increments the value and generates a unique, human-readable ID (e.g. `CONS108`), guaranteeing unique sequential codes across draft and committed states.

### 3.2 Timesheet Prepopulation Engine (`timesheets-handler.js`)
* **Hook**: Registered on `before(['UPDATE', 'PATCH'])` on `TimesheetHeaders` / `TimesheetHeaders.drafts`.
* **Logic Flow**:
  1. **Consultant Select Flow**:
     * When `consultant_ID` is updated, reads the consultant's profile.
     * Automatically retrieves the consultant's `billingType` (e.g. `WEEKLY`) and patches it to the header.
     * Clears previous dates (`week` and `month`) and purges any child timesheet items.
  2. **Billing Type Selection Trigger**:
     * Prepopulation only executes when `week` (for Weekly) or `month` (for Monthly) is explicitly chosen.
     * **Weekly Prepopulation**:
       * Parses the start date of the selected `week`.
       * Runs a loop generating dates for Monday through Sunday (7 slots).
       * Queries `ProjectAssignments` to locate a project assigned to this consultant covering the selected week. If found, it defaults `project_ID` on the slots.
       * Inserts 7 draft rows into `Timesheets.drafts` linked to the header draft with `hoursWorked = 0`.
     * **Monthly Prepopulation**:
       * Generates dates representing all Mondays falling within the selected `month`.
       * Defaults `project_ID` using the consultant's assignment history.
       * Inserts draft rows representing each Monday into `Timesheets.drafts`.
     * **Hourly Flow**:
       * Keeps child list empty. User adds rows manually using the table toolbar actions.

### 3.3 Timesheet Validation Hook
* **Hook**: Registered on `before(['CREATE', 'UPDATE', 'PATCH'])` on `Timesheets` / `Timesheets.drafts`.
* **Logic Flow**:
  1. **Time Math Computation**:
     * Parses `startTime` and `endTime` fields.
     * Calculates `hoursWorked` (e.g. `endTime - startTime`).
     * Accounts for shifts crossing midnight (e.g. `01:00` - `22:00` resolves to `3 hours` using `if (diff < 0) diff += 24`).
     * Automatically sets calculated hours.
  2. **Key Resolution**:
     * Resolves the parent `header`'s `consultant_ID` and defaults the timesheet's `consultant_ID` automatically. This avoids validation errors for inline-created table rows.
  3. **Operational Controls**:
     * Blocks update or deletion of timesheets if they have been attached to a Customer Invoice Item (`customerInvoiceItem_ID` is set) or Vendor Invoice Item (`vendorInvoiceItem_ID` is set).
     * Validates that the timesheet date falls within the consultant's `ProjectAssignments` validity range.
     * Validates that there is a `CustomerContract` associated with the project that is `ACTIVE` and covers the timesheet date.
     * Enforces hours worked limits (draft: `>= 0`, active: `> 0` and `<= 24`).

### 3.4 Customer Invoice Calculation & Budget Check (`invoices-handler.js`)
* **Hook**:
  * **Calculation**: Registered on `after('PATCH', CustomerInvoices)` (on draft).
  * **Headroom Check**: Registered on `before(['CREATE', 'UPDATE'], CustomerInvoices)` (on activation/active save).
* **Logic Flow**:
  1. **Automatic Aggregation**:
     * When `customerContract_ID` changes on the invoice draft, the handler first detaches any previously linked timesheets (sets `customerInvoiceItem_ID = null` and `customerInvoice_ID = null` on them) and purges existing draft items.
     * Queries APPROVED and unbilled timesheets (`customerInvoiceItem_ID = null`) matching the contract's project.
     * Groups timesheets by consultant. For each group, it creates a `CustomerInvoiceItems` draft row.
     * Looks up the consultant's `customSellRate` in `ProjectAssignments`, computes `quantity` (sum of hours), `rate`, and `amount = quantity * rate`.
     * Associates the timesheets with the new draft invoice item (`customerInvoiceItem_ID`) and sets the parent helper (`customerInvoice_ID`).
     * Sums up the calculated line item amounts to update the parent invoice draft `totalAmount`.
  2. **Contract Budget Cap Validation**:
     * When activation is triggered, loops through all invoice items in `CustomerInvoiceItems`.
     * Queries all previously committed invoice items (`status_code != 'DRAFT'`) against the same `CustomerContractItems` contract item.
     * Sums the total billed amounts and adds the current item value.
     * Rejects the save if the sum exceeds the `CustomerContractItems.targetValue` cap.
  3. **PO Drawdown Headroom Check**:
     * If a `CustomerPOItem` is linked to an invoice item, it sums prior committed invoice items against the same PO item.
     * Rejects the save if the PO item's `allocatedAmount` limit is exceeded.

### 3.5 Vendor Invoice Headroom Validation
* **Hook**: Registered on `before(['CREATE', 'UPDATE'], VendorInvoices)` (on activation).
* **Logic Flow**:
  1. Loops through all invoice items in `VendorInvoiceItems`.
  2. For each item, reads the linked `VendorPOItems` PO item record.
  3. Sums the `amount` of all previously committed invoice items against this PO item.
  4. Calculates the remaining headroom (`orderedAmount` minus prior billed).
  5. If the current vendor invoice item amount exceeds the remaining headroom, blocks the save with an error to prevent over-billing the PO item.

---

## 4. Security, GDPR & Access Scopes

### 4.1 GDPR Sensitive Information Masking
* **Hook**: Registered on `after('READ', Consultants)`.
* **Logic Flow**:
  1. Checks the current logged-in user.
  2. Queries the `Users` entity to determine their role (`userType_code`).
  3. If the user is **NOT** an `ADMIN` and is **NOT** the consultant reading their own record (i.e. `Consultants.ID != user.consultant_ID`), it intercepts the result stream.
  4. Redacts the sensitive banking fields, setting them to `null` before sending to the client:
     * `bankName`
     * `bankAccountNumber`
     * `bankRoutingNumber`
     * `swiftCode`

### 4.2 Attribute-Based Access Control (ABAC) Query Scoping
* **Hook**: Registered on `before('READ', ...)` for `Consultants`, `CustomerContracts`, `VendorContracts`, `CustomerInvoices`, `VendorInvoices`.
* **Logic Flow**:
  1. Verifies if the logged-in user has the `Partner` role.
  2. Extracts the `businessPartnerId` attribute linked to their user account.
  3. Automatically injects a filter clause to the incoming SQL query at runtime:
     * For Contracts & Invoices: `customer_ID = bpId` or `vendor_ID = bpId`
     * For Consultants: `vendor_ID = bpId`
  4. This ensures Partner users can only query, read, or list records belonging to their respective business partner agency, preventing unauthorized cross-tenant data access.
