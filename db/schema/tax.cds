namespace contractmanagement;

using { cuid, managed, Currency } from '@sap/cds/common';

/**
 * Configurable tax code master (e.g., GST_18, GST_12, GST_5, EXEMPT, NIL_RATED, ZERO_RATED, NON_GST).
 * Do not hardcode statutory tax rates in application code; configure them via TaxRules.
 */
@assert.unique: { taxCode: [ code ] }
entity TaxCodes : cuid, managed {
    code        : String(30)  @mandatory;
    name        : String(100) @mandatory;
    taxability  : String(20)  @mandatory; // TAXABLE | EXEMPT | NIL_RATED | ZERO_RATED | NON_GST
    description : String(255);
    isActive    : Boolean default true;
}

/**
 * HSN (goods) / SAC (services) code registry mapped to a default TaxCode.
 */
@assert.unique: { hsnSacCode: [ code ] }
entity HsnSacCodes : cuid, managed {
    code           : String(20)  @mandatory;
    codeType       : String(10)  @mandatory; // HSN | SAC
    description    : String(255) @mandatory;
    defaultTaxCode : Association to TaxCodes;
    isActive       : Boolean default true;
}

/**
 * Effective-dated GST tax rules. All statutory rates MUST live here, never hardcoded in JS.
 * NOTE: Verify configured rates against current GST notifications with a qualified CA.
 */
entity TaxRules : cuid, managed {
    taxCode       : Association to TaxCodes @mandatory;
    supplyType    : String(20)              @mandatory; // INTRA_STATE | INTER_STATE | UT | EXPORT | SEZ
    cgstRate      : Decimal(7, 4) default 0;
    sgstRate      : Decimal(7, 4) default 0;
    igstRate      : Decimal(7, 4) default 0;
    utgstRate     : Decimal(7, 4) default 0;
    cessRate      : Decimal(7, 4) default 0;
    effectiveFrom : Date                    @mandatory;
    effectiveTo   : Date;
    isActive      : Boolean default true;
    notes         : String(500);
}

/**
 * Effective-dated Indian Income Tax TDS section configuration (e.g., 194C, 194J, 194H).
 * NOTE: Verify thresholds and rates against current Finance Act rules with a qualified CA.
 */
entity TdsSections : cuid, managed {
    sectionCode     : String(20)  @mandatory;
    description     : String(255) @mandatory;
    entityType      : String(20)  default 'ALL'; // INDIVIDUAL | HUF | COMPANY | FIRM | ALL
    rate            : Decimal(7, 4) @mandatory;
    noPanRate       : Decimal(7, 4) default 20;
    singleThreshold : Decimal(15, 2) default 0;
    annualThreshold : Decimal(15, 2) default 0;
    effectiveFrom   : Date        @mandatory;
    effectiveTo     : Date;
    isActive        : Boolean default true;
}

/**
 * Effective-dated currency exchange rates for reporting conversion.
 */
@assert.unique: { fxPairDate: [ fromCurrency, toCurrency, effectiveDate ] }
entity ExchangeRates : cuid, managed {
    fromCurrency  : Currency @mandatory;
    toCurrency    : Currency @mandatory;
    rate          : Decimal(18, 6) @mandatory;
    effectiveDate : Date     @mandatory;
    source        : String(50);
}

/**
 * Immutable payment ledger supporting partial payments, TDS deductions, and explicit reversals
 * for both CustomerInvoices (AR) and VendorInvoices (AP).
 */
entity Payments : cuid, managed {
    invoiceType : String(20)     @mandatory; // CUSTOMER | VENDOR
    invoiceId   : UUID           @mandatory;
    paymentDate : Date           @mandatory;
    amount      : Decimal(15, 2) @mandatory; // Gross invoice amount settled by this entry (negative for reversal)
    tdsAmount   : Decimal(15, 2) default 0;
    netAmount   : Decimal(15, 2) @mandatory; // Cash moved (amount - tdsAmount)
    currency    : Currency       @mandatory;
    method      : String(30);                // BANK_TRANSFER | UPI | NEFT | RTGS | CHEQUE | CARD | OTHER
    referenceNo : String(100);
    status      : String(20) default 'POSTED'; // POSTED | REVERSED
    reversalOf  : Association to Payments;
    reason      : String(500);
}
