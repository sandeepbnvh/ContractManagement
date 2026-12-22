# SAP CAP Contract Management Application

A comprehensive SAP Cloud Application Programming Model (CAP) application for managing customer and vendor contracts, purchase orders, consultant allocations, timesheets, and accounts receivable/payable invoicing.

---

## Data Model Architecture & ER Diagram

The application's data model comprises 6 core domains and 22 entities defined in CDS (`db/schema/`).

```mermaid
erDiagram

    %% ─── MASTER DATA & AUTHENTICATION ───
    BusinessPartners {
        UUID ID PK
        String bpNumber
        String name
        String legalName
        String roleType_code FK
        String taxId
        String email
        String phone
        String website
        String status_code FK
        String bankName
        String bankAccountNumber
        String bankRoutingNumber
        String swiftCode
    }

    Users {
        UUID ID PK
        String username
        String password
        String email
        String userType_code FK
        UUID consultant_ID FK
        UUID businessPartner_ID FK
        LargeBinary profilePic
        String profilePicMimeType
        String profilePicFileName
    }

    Consultants {
        UUID ID PK
        String firstName
        String lastName
        String fullName
        String email
        String phone
        Date dateOfBirth
        String employeeId
        String billingType
        String designation
        Date dateOfJoining
        String source_code
        String status_code FK
        UUID vendor_ID FK
        Decimal buyRate
        Decimal sellRate
        String currency_code
        String country_code
        String bankName
        String bankAccountNumber
        String bankRoutingNumber
        String swiftCode
    }

    Projects {
        UUID ID PK
        String projectCode
        String name
        String description
        UUID customer_ID FK
        Date startDate
        Date endDate
        String status_code FK
    }

    ProjectAssignments {
        UUID ID PK
        UUID consultant_ID FK
        UUID project_ID FK
        Date startDate
        Date endDate
        Decimal customSellRate
        Decimal customBuyRate
        String currency_code
    }

    %% ─── SELL-SIDE (CUSTOMER CONTRACTS & POs) ───
    CustomerContracts {
        UUID ID PK
        String contractNumber
        String description
        UUID customer_ID FK
        UUID project_ID FK
        Date startDate
        Date endDate
        Decimal totalValue
        String currency_code
        String status_code FK
    }

    CustomerContractItems {
        UUID ID PK
        String itemNumber
        String description
        String billingModel
        Decimal targetValue
        String currency_code
        UUID contract_ID FK
    }

    CustomerPOs {
        UUID ID PK
        String poNumber
        Date date
        String status_code FK
        UUID customerContract_ID FK
    }

    CustomerPOItems {
        UUID ID PK
        String itemNumber
        Decimal allocatedAmount
        String currency_code
        UUID contractItem_ID FK
        UUID po_ID FK
    }

    %% ─── BUY-SIDE (VENDOR CONTRACTS & POs) ───
    VendorContracts {
        UUID ID PK
        String contractNumber
        String description
        UUID vendor_ID FK
        UUID project_ID FK
        Date startDate
        Date endDate
        Decimal valueLimit
        String currency_code
        String status_code FK
    }

    VendorContractItems {
        UUID ID PK
        String itemNumber
        String description
        Decimal targetValue
        String currency_code
        UUID contract_ID FK
    }

    VendorPOs {
        UUID ID PK
        String poNumber
        Date date
        UUID vendorContract_ID FK
        String status_code FK
    }

    VendorPOItems {
        UUID ID PK
        String itemNumber
        Decimal orderedAmount
        String currency_code
        String poType_code FK
        UUID project_ID FK
        UUID vendorContractItem_ID FK
        UUID po_ID FK
    }

    %% ─── TIME TRACKING ───
    TimesheetHeaders {
        UUID ID PK
        String timesheetNumber
        UUID consultant_ID FK
        String billingType
        Date month
        Date week
        String status_code FK
    }

    Timesheets {
        UUID ID PK
        UUID header_ID FK
        UUID consultant_ID FK
        UUID project_ID FK
        UUID customerInvoiceItem_ID FK
        UUID vendorInvoiceItem_ID FK
        UUID customerInvoice_ID FK
        UUID vendorInvoice_ID FK
        Date date
        Time startTime
        Time endTime
        Decimal hoursWorked
        String description
        String taskDetails
        String status_code FK
        String type_code FK
    }

    %% ─── INVOICING (AR & AP) ───
    CustomerInvoices {
        UUID ID PK
        String invoiceNumber
        UUID customer_ID FK
        UUID project_ID FK
        UUID customerContract_ID FK
        UUID customerPO_ID FK
        Date billingPeriodStart
        Date billingPeriodEnd
        Decimal totalAmount
        Decimal taxAmount
        String currency_code
        Date dueDate
        String status_code FK
    }

    CustomerInvoiceItems {
        UUID ID PK
        String itemNumber
        String description
        Decimal quantity
        Decimal rate
        Decimal amount
        UUID project_ID FK
        UUID customerContractItem_ID FK
        UUID customerPOItem_ID FK
        UUID invoice_ID FK
    }

    VendorInvoices {
        UUID ID PK
        String vendorInvoiceRef
        String invoiceNumber
        UUID vendor_ID FK
        UUID vendorContract_ID FK
        UUID vendorPO_ID FK
        Decimal totalAmount
        Decimal taxAmount
        String currency_code
        Date receivedDate
        Date dueDate
        String status_code FK
    }

    VendorInvoiceItems {
        UUID ID PK
        String itemNumber
        String description
        Decimal amount
        UUID vendorPOItem_ID FK
        UUID invoice_ID FK
    }

    %% ─── SHARED EXTENSIONS ───
    Notes {
        UUID ID PK
        UUID refId
        String refType
        String title
        String content
        String author
    }

    Attachments {
        UUID ID PK
        UUID refId
        String refType
        LargeBinary content
        String mimeType
        String fileName
        Integer size
        String uploadedBy
        DateTime uploadedOn
    }

    %% ─── RELATIONSHIPS ───
    BusinessPartners ||--o{ Users : "portal user link"
    BusinessPartners ||--o{ Consultants : "supplying vendor"
    BusinessPartners ||--o{ Projects : "customer"
    BusinessPartners ||--o{ CustomerContracts : "customer party"
    BusinessPartners ||--o{ VendorContracts : "vendor party"
    BusinessPartners ||--o{ CustomerInvoices : "billed customer"
    BusinessPartners ||--o{ VendorInvoices : "issuing vendor"

    Consultants ||--o{ Users : "consultant account"
    Consultants ||--|{ ProjectAssignments : "assigned to"
    Consultants ||--o{ TimesheetHeaders : "submits"
    Consultants ||--o{ Timesheets : "logs hours"

    Projects ||--|{ ProjectAssignments : "staffed by"
    Projects ||--o{ CustomerContracts : "governed by"
    Projects ||--o{ VendorContracts : "supported by"
    Projects ||--o{ VendorPOItems : "funded under"
    Projects ||--o{ Timesheets : "logged against"
    Projects ||--o{ CustomerInvoices : "invoiced for"

    CustomerContracts ||--|{ CustomerContractItems : "composed of"
    CustomerContracts ||--o{ CustomerPOs : "funded by"
    CustomerContracts ||--o{ CustomerInvoices : "billed against"

    CustomerContractItems ||--o{ CustomerPOItems : "mapped to"
    CustomerContractItems ||--o{ CustomerInvoiceItems : "invoiced via"

    CustomerPOs ||--|{ CustomerPOItems : "composed of"
    CustomerPOs ||--o{ CustomerInvoices : "drawn down by"

    CustomerPOItems ||--o{ CustomerInvoiceItems : "allocates to"

    VendorContracts ||--|{ VendorContractItems : "composed of"
    VendorContracts ||--o{ VendorPOs : "issued under"
    VendorContracts ||--o{ VendorInvoices : "billed against"

    VendorContractItems ||--o{ VendorPOItems : "ordered via"

    VendorPOs ||--|{ VendorPOItems : "composed of"
    VendorPOs ||--o{ VendorInvoices : "drawn down by"

    VendorPOItems ||--o{ VendorInvoiceItems : "settled via"

    TimesheetHeaders ||--|{ Timesheets : "composed of"

    Timesheets }o--o| CustomerInvoiceItems : "billed in"
    Timesheets }o--o| VendorInvoiceItems : "settled in"
    Timesheets }o--o| CustomerInvoices : "customer invoice ref"
    Timesheets }o--o| VendorInvoices : "vendor invoice ref"

    CustomerInvoices ||--|{ CustomerInvoiceItems : "composed of"
    VendorInvoices ||--|{ VendorInvoiceItems : "composed of"

    BusinessPartners ||--o{ Notes : "polymorphic"
    Consultants ||--o{ Notes : "polymorphic"
    Projects ||--o{ Notes : "polymorphic"
    CustomerContracts ||--o{ Notes : "polymorphic"
    VendorContracts ||--o{ Notes : "polymorphic"
    CustomerInvoices ||--o{ Notes : "polymorphic"
    VendorInvoices ||--o{ Notes : "polymorphic"

    BusinessPartners ||--o{ Attachments : "polymorphic"
    Consultants ||--o{ Attachments : "polymorphic"
    Projects ||--o{ Attachments : "polymorphic"
    CustomerContracts ||--o{ Attachments : "polymorphic"
    VendorContracts ||--o{ Attachments : "polymorphic"
    CustomerInvoices ||--o{ Attachments : "polymorphic"
    VendorInvoices ||--o{ Attachments : "polymorphic"
```

---

## Domain Breakdown & Key CDS Files

| Domain | File Path | Key Entities |
| :--- | :--- | :--- |
| **Index** | [`db/schema.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema.cds) | Schema index & namespaces |
| **Master Data** | [`db/schema/business-partners.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/business-partners.cds) | `BusinessPartners` |
| **Workforce & Auth** | [`db/schema/consultants.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/consultants.cds) | `Consultants`, `Users`, `ProjectAssignments` |
| **Projects** | [`db/schema/projects.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/projects.cds) | `Projects` |
| **Contracts & POs** | [`db/schema/contracts.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/contracts.cds) | `CustomerContracts`, `CustomerContractItems`, `CustomerPOs`, `CustomerPOItems`, `VendorContracts`, `VendorContractItems`, `VendorPOs`, `VendorPOItems` |
| **Timesheets** | [`db/schema/timesheets.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/timesheets.cds) | `TimesheetHeaders`, `Timesheets` |
| **Invoicing** | [`db/schema/invoices.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/invoices.cds) | `CustomerInvoices`, `CustomerInvoiceItems`, `VendorInvoices`, `VendorInvoiceItems` |
| **Attachments & Notes** | [`db/schema/attachments.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/attachments.cds) | `Notes`, `Attachments` |
| **Associations** | [`db/schema/associations.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/schema/associations.cds) | Entity extensions & cross-entity links |
| **Statuses & Types** | [`db/statuses.cds`](file:///Users/sandeep/projects/CAP/ContractManagement/db/statuses.cds) | CodeLists for statuses and types |

---

## Project Structure

```
.
├── app/                  # UI frontend applications (Fiori elements & custom)
├── db/                   # Database domain models and seed CSV data
│   ├── schema/           # CDS domain schema modular definitions
│   ├── schema.cds        # Main schema entry point
│   └── statuses.cds      # SAP CodeList lookup entities
├── srv/                  # OData / REST Service definitions & custom handlers
│   ├── handlers/         # Express / CAP event handlers (contracts, invoices, timesheets, etc.)
│   ├── contract-service.cds # Main OData service definition
│   └── custom-auth.js    # Custom authentication handler
├── package.json          # Node.js dependencies & scripts
└── readme.md             # Project documentation & data model diagram
```

---

## Running the Application Locally

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the local CDS development server:
   ```bash
   npx cds watch
   ```

3. Open your browser at `http://localhost:4004` to access OData endpoints and Fiori preview apps.
