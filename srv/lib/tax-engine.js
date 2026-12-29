'use strict';

/**
 * Configurable, effective-dated Indian GST & TDS calculation engine.
 *
 * IMPORTANT:
 * - ZERO statutory tax rates are hardcoded in this module.
 * - All GST rates (CGST/SGST/IGST/UTGST/Cess) and TDS rates/thresholds MUST be
 *   supplied from effective-dated database records (`TaxRules`, `TdsSections`).
 * - This module provides calculation readiness & immutable audit snapshots only.
 *   It does NOT certify statutory compliance; verify configured rules with a
 *   qualified Chartered Accountant before production filing.
 */

const {
    toMinor,
    fromMinor,
    percentOfMinor,
    divRoundHalfUp,
    pow10,
    roundToWholeUnit
} = require('./financial-engine');
const { throwBadRequest } = require('./errors');

const VALID_TAXABILITIES = new Set(['TAXABLE', 'EXEMPT', 'NIL_RATED', 'ZERO_RATED', 'NON_GST']);
const VALID_DOC_TYPES = new Set(['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE']);

/**
 * Determine GST supply type from supplier & place-of-supply state codes.
 */
function determineSupplyType({
    supplierStateCode,
    placeOfSupplyStateCode,
    isPlaceOfSupplyUT = false,
    isSez = false,
    isExport = false
}) {
    if (isExport) return 'EXPORT';
    if (isSez) return 'SEZ';
    const sup = String(supplierStateCode || '').trim();
    const pos = String(placeOfSupplyStateCode || '').trim();
    if (!sup || !pos) {
        throwBadRequest('Both supplierStateCode and placeOfSupplyStateCode are required to determine GST supply type.');
    }
    if (sup !== pos) return 'INTER_STATE';
    return isPlaceOfSupplyUT ? 'UT' : 'INTRA_STATE';
}

/**
 * Resolve an active, effective-dated TaxRule from a list of rule records (or DB query helper).
 * Strictly refuses missing or ambiguous rules — never falls back to a hardcoded rate.
 */
function selectEffectiveRule(rules, { taxCode, supplyType, invoiceDate }) {
    const dt = String(invoiceDate || '').slice(0, 10);
    if (!dt) throwBadRequest('invoiceDate is required for effective-dated tax rule lookup.');

    const matches = (rules || []).filter((r) => {
        if (r.isActive === false) return false;
        const rCode = r.taxCode_code || r.taxCode?.code || r.taxCode_ID || r.taxCode;
        if (taxCode && rCode && String(rCode) !== String(taxCode)) return false;
        if (supplyType && String(r.supplyType) !== String(supplyType)) return false;
        const from = r.effectiveFrom ? String(r.effectiveFrom).slice(0, 10) : '';
        const to = r.effectiveTo ? String(r.effectiveTo).slice(0, 10) : '';
        if (from && dt < from) return false;
        if (to && dt > to) return false;
        return true;
    });

    if (matches.length === 0) {
        throwBadRequest(`No active TaxRule found for taxCode='${taxCode}', supplyType='${supplyType}' on '${dt}'.`);
    }
    // Sort most-recent effectiveFrom first
    matches.sort((a, b) => String(b.effectiveFrom || '').localeCompare(String(a.effectiveFrom || '')));
    return matches[0];
}

/**
 * Look up an effective-dated TaxRule from CDS DB entities (`contractmanagement.TaxRules`).
 */
async function lookupTaxRuleFromDb(db, { taxCodeIdOrCode, supplyType, invoiceDate }) {
    const { TaxRules, TaxCodes } = db.entities('contractmanagement');
    let taxCodeId = taxCodeIdOrCode;
    const byCode = await SELECT.one.from(TaxCodes).where({ code: taxCodeIdOrCode });
    if (byCode) taxCodeId = byCode.ID;

    const rules = await SELECT.from(TaxRules).where({
        taxCode_ID: taxCodeId,
        supplyType,
        isActive: true
    });
    return selectEffectiveRule(rules, { supplyType, invoiceDate });
}

/**
 * Calculate GST breakdown for a single line item or invoice amount in exact BigInt minor units.
 *
 * Supports:
 * - TAXABLE, EXEMPT, NIL_RATED, ZERO_RATED, NON_GST
 * - INTRA_STATE (CGST + SGST), UT (CGST + UTGST), INTER_STATE / EXPORT / SEZ (IGST), Cess
 * - Tax-exclusive (add tax on top) and tax-inclusive (back-calculate taxable base from gross)
 * - Reverse Charge Mechanism (RCM): computes tax liability for self-invoice/reporting,
 *   but does NOT add GST to the payableAmount owed to the supplier.
 * - Credit Notes: sign inversion helper (`sign = -1`) for reporting adjustments.
 */
function calculateGst({
    amount,
    taxability = 'TAXABLE',
    rule = null,
    isTaxInclusive = false,
    isReverseCharge = false,
    documentType = 'INVOICE',
    currencyDecimals = 2,
    applyWholeUnitRoundOff = false
}) {
    const normTaxability = String(taxability || 'TAXABLE').toUpperCase();
    if (!VALID_TAXABILITIES.has(normTaxability)) {
        throwBadRequest(`Invalid taxability classification: '${taxability}'.`);
    }
    const normDocType = String(documentType || 'INVOICE').toUpperCase();
    if (!VALID_DOC_TYPES.has(normDocType)) {
        throwBadRequest(`Invalid documentType: '${documentType}'.`);
    }

    const inputMinor = toMinor(amount, currencyDecimals);
    if (inputMinor < 0n) throwBadRequest('Taxable/input amount cannot be negative.');

    // Non-taxable supplies yield zero tax components
    const isZeroTax = normTaxability !== 'TAXABLE';
    const cgstRate = isZeroTax ? 0 : Number(rule?.cgstRate || 0);
    const sgstRate = isZeroTax ? 0 : Number(rule?.sgstRate || 0);
    const igstRate = isZeroTax ? 0 : Number(rule?.igstRate || 0);
    const utgstRate = isZeroTax ? 0 : Number(rule?.utgstRate || 0);
    const cessRate = isZeroTax ? 0 : Number(rule?.cessRate || 0);

    if (!isZeroTax && !rule) {
        throwBadRequest(`A configured TaxRule is required for '${normTaxability}' supply.`);
    }

    let taxableMinor;
    if (isTaxInclusive && !isZeroTax) {
        const totalRateScaled =
            toMinor(cgstRate, 4) +
            toMinor(sgstRate, 4) +
            toMinor(igstRate, 4) +
            toMinor(utgstRate, 4) +
            toMinor(cessRate, 4);
        const hundred = 100n * pow10(4);
        taxableMinor = divRoundHalfUp(inputMinor * hundred, hundred + totalRateScaled);
    } else {
        taxableMinor = inputMinor;
    }

    const cgstMinor = isZeroTax ? 0n : percentOfMinor(taxableMinor, cgstRate, 4);
    const sgstMinor = isZeroTax ? 0n : percentOfMinor(taxableMinor, sgstRate, 4);
    const igstMinor = isZeroTax ? 0n : percentOfMinor(taxableMinor, igstRate, 4);
    const utgstMinor = isZeroTax ? 0n : percentOfMinor(taxableMinor, utgstRate, 4);
    const cessMinor = isZeroTax ? 0n : percentOfMinor(taxableMinor, cessRate, 4);

    const totalTaxMinor = cgstMinor + sgstMinor + igstMinor + utgstMinor + cessMinor;

    // Under Reverse Charge (RCM), supplier invoice payable excludes GST (recipient pays govt directly)
    const invoiceTaxAddedMinor = isReverseCharge ? 0n : totalTaxMinor;
    const rawTotalMinor = taxableMinor + invoiceTaxAddedMinor;

    let roundOffMinor = 0n;
    let finalTotalMinor = rawTotalMinor;
    if (applyWholeUnitRoundOff) {
        const r = roundToWholeUnit(rawTotalMinor, currencyDecimals);
        roundOffMinor = r.roundOffMinor;
        finalTotalMinor = r.roundedMinor;
    }

    // Credit note sign multiplier for net reporting adjustments
    const reportingSign = normDocType === 'CREDIT_NOTE' ? -1 : 1;

    return {
        taxability: normTaxability,
        documentType: normDocType,
        reportingSign,
        supplyType: rule?.supplyType || null,
        isReverseCharge: Boolean(isReverseCharge),
        isTaxInclusive: Boolean(isTaxInclusive),
        cgstRate,
        sgstRate,
        igstRate,
        utgstRate,
        cessRate,
        taxableAmount: fromMinor(taxableMinor, currencyDecimals),
        cgstAmount: fromMinor(cgstMinor, currencyDecimals),
        sgstAmount: fromMinor(sgstMinor, currencyDecimals),
        igstAmount: fromMinor(igstMinor, currencyDecimals),
        utgstAmount: fromMinor(utgstMinor, currencyDecimals),
        cessAmount: fromMinor(cessMinor, currencyDecimals),
        totalTaxAmount: fromMinor(totalTaxMinor, currencyDecimals),
        invoiceTaxAddedAmount: fromMinor(invoiceTaxAddedMinor, currencyDecimals),
        roundOffAmount: fromMinor(roundOffMinor, currencyDecimals),
        totalAmount: fromMinor(finalTotalMinor, currencyDecimals),
        minor: {
            taxableMinor,
            cgstMinor,
            sgstMinor,
            igstMinor,
            utgstMinor,
            cessMinor,
            totalTaxMinor,
            invoiceTaxAddedMinor,
            roundOffMinor,
            finalTotalMinor
        }
    };
}

/**
 * Resolve an effective-dated TDS section from a list of configured `TdsSections`.
 */
function selectEffectiveTdsSection(sections, { sectionCode, entityType = 'ALL', invoiceDate }) {
    const dt = String(invoiceDate || '').slice(0, 10);
    if (!dt) throwBadRequest('invoiceDate is required for effective-dated TDS rule lookup.');

    const candidates = (sections || []).filter((s) => {
        if (s.isActive === false) return false;
        if (String(s.sectionCode) !== String(sectionCode)) return false;
        const sType = String(s.entityType || 'ALL').toUpperCase();
        if (sType !== 'ALL' && sType !== String(entityType || 'ALL').toUpperCase()) return false;
        const from = s.effectiveFrom ? String(s.effectiveFrom).slice(0, 10) : '';
        const to = s.effectiveTo ? String(s.effectiveTo).slice(0, 10) : '';
        if (from && dt < from) return false;
        if (to && dt > to) return false;
        return true;
    });

    if (candidates.length === 0) {
        throwBadRequest(`No active TdsSection found for section='${sectionCode}', entityType='${entityType}' on '${dt}'.`);
    }
    // Prefer exact entityType over ALL, then newest effectiveFrom
    candidates.sort((a, b) => {
        const aExact = String(a.entityType || 'ALL').toUpperCase() !== 'ALL' ? 1 : 0;
        const bExact = String(b.entityType || 'ALL').toUpperCase() !== 'ALL' ? 1 : 0;
        if (bExact !== aExact) return bExact - aExact;
        return String(b.effectiveFrom || '').localeCompare(String(a.effectiveFrom || ''));
    });
    return candidates[0];
}

/**
 * Calculate TDS deduction for a vendor invoice using configured TdsSection rules.
 * Handles:
 * - Single invoice threshold & FY cumulative annual threshold
 * - Missing PAN higher rate (e.g. configured `noPanRate`)
 * - Valid lower/nil deduction certificate override
 */
function calculateTds({
    vendor,
    tdsSection,
    baseAmount,
    grossPayableAmount,
    cumulativeFyBase = 0,
    invoiceDate,
    currencyDecimals = 2
}) {
    const baseMinor = toMinor(baseAmount, currencyDecimals);
    const grossMinor = toMinor(grossPayableAmount !== undefined ? grossPayableAmount : baseAmount, currencyDecimals);
    const cumMinor = toMinor(cumulativeFyBase, currencyDecimals);

    if (!vendor?.isTdsApplicable) {
        return {
            applicable: false,
            sectionCode: null,
            rate: 0,
            tdsAmount: fromMinor(0n, currencyDecimals),
            netPayableAmount: fromMinor(grossMinor, currencyDecimals),
            reason: 'TDS not applicable for vendor.'
        };
    }
    if (!tdsSection) {
        throwBadRequest('Configured TdsSection is required when vendor.isTdsApplicable is true.');
    }

    const singleThreshMinor = toMinor(tdsSection.singleThreshold || 0, currencyDecimals);
    const annualThreshMinor = toMinor(tdsSection.annualThreshold || 0, currencyDecimals);
    const projectedFyMinor = cumMinor + baseMinor;

    const meetsSingle = singleThreshMinor === 0n || baseMinor > singleThreshMinor;
    const meetsAnnual = annualThreshMinor === 0n || projectedFyMinor > annualThreshMinor;

    if (!meetsSingle && !meetsAnnual) {
        return {
            applicable: false,
            sectionCode: tdsSection.sectionCode,
            rate: 0,
            tdsAmount: fromMinor(0n, currencyDecimals),
            netPayableAmount: fromMinor(grossMinor, currencyDecimals),
            reason: 'Below configured single and annual TDS thresholds.'
        };
    }

    const dt = String(invoiceDate || '').slice(0, 10);
    const panStr = String(vendor.pan || '').trim().toUpperCase();
    const hasPan = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panStr);
    const certValid =
        vendor.tdsLowerCertNo &&
        vendor.tdsLowerCertRate !== undefined &&
        vendor.tdsLowerCertRate !== null &&
        (!vendor.tdsLowerCertValidTo || dt <= String(vendor.tdsLowerCertValidTo).slice(0, 10));

    let appliedRate;
    let reason;
    if (certValid) {
        appliedRate = Number(vendor.tdsLowerCertRate);
        reason = `Lower/nil deduction certificate ${vendor.tdsLowerCertNo} applied.`;
    } else if (!hasPan) {
        appliedRate = Number(tdsSection.noPanRate ?? tdsSection.rate);
        reason = 'Higher rate applied due to missing PAN.';
    } else {
        appliedRate = Number(tdsSection.rate);
        reason = `Standard configured rate for section ${tdsSection.sectionCode}.`;
    }

    const tdsMinor = percentOfMinor(baseMinor, appliedRate, 4);
    const netPayableMinor = grossMinor - tdsMinor;

    return {
        applicable: true,
        sectionCode: tdsSection.sectionCode,
        rate: appliedRate,
        tdsAmount: fromMinor(tdsMinor, currencyDecimals),
        netPayableAmount: fromMinor(netPayableMinor, currencyDecimals),
        reason
    };
}

/**
 * Create an immutable JSON tax snapshot at invoice issuance/approval.
 */
function buildTaxSnapshot({ rule, gstResult, tdsResult = null, hsnSacCode = null, supplierStateCode = null, placeOfSupplyStateCode = null, partyGstin = null, partyPan = null, capturedAt = null }) {
    return JSON.stringify({
        version: 1,
        capturedAt: capturedAt || new Date().toISOString(),
        hsnSacCode,
        supplierStateCode,
        placeOfSupplyStateCode,
        partyGstin,
        partyPan,
        ruleId: rule?.ID || null,
        supplyType: gstResult?.supplyType || rule?.supplyType || null,
        effectiveFrom: rule?.effectiveFrom || null,
        effectiveTo: rule?.effectiveTo || null,
        taxability: gstResult?.taxability || null,
        isReverseCharge: Boolean(gstResult?.isReverseCharge),
        isTaxInclusive: Boolean(gstResult?.isTaxInclusive),
        rates: {
            cgst: gstResult?.cgstRate || 0,
            sgst: gstResult?.sgstRate || 0,
            igst: gstResult?.igstRate || 0,
            utgst: gstResult?.utgstRate || 0,
            cess: gstResult?.cessRate || 0
        },
        amounts: {
            taxable: gstResult?.taxableAmount || '0.00',
            cgst: gstResult?.cgstAmount || '0.00',
            sgst: gstResult?.sgstAmount || '0.00',
            igst: gstResult?.igstAmount || '0.00',
            utgst: gstResult?.utgstAmount || '0.00',
            cess: gstResult?.cessAmount || '0.00',
            totalTax: gstResult?.totalTaxAmount || '0.00',
            roundOff: gstResult?.roundOffAmount || '0.00',
            total: gstResult?.totalAmount || '0.00'
        },
        tds: tdsResult
            ? {
                applicable: Boolean(tdsResult.applicable),
                sectionCode: tdsResult.sectionCode || null,
                rate: tdsResult.rate || 0,
                amount: tdsResult.tdsAmount || '0.00',
                netPayable: tdsResult.netPayableAmount || null,
                reason: tdsResult.reason || null
            }
            : null
    });
}

/**
 * Build a GST summary row for GSTR-1 / GSTR-3B style internal reporting.
 */
function summarizeGstInvoices(invoices, currencyDecimals = 2) {
    let taxable = 0n;
    let cgst = 0n;
    let sgst = 0n;
    let igst = 0n;
    let utgst = 0n;
    let cess = 0n;
    let total = 0n;
    let rcmTaxable = 0n;

    for (const inv of invoices || []) {
        const sign = String(inv.documentType || 'INVOICE').toUpperCase() === 'CREDIT_NOTE' ? -1n : 1n;
        const taxBase = toMinor(inv.taxableAmount ?? inv.subtotalAmount ?? inv.totalAmount ?? 0, currencyDecimals) * sign;
        taxable += taxBase;
        cgst += toMinor(inv.cgstAmount || 0, currencyDecimals) * sign;
        sgst += toMinor(inv.sgstAmount || 0, currencyDecimals) * sign;
        igst += toMinor(inv.igstAmount || 0, currencyDecimals) * sign;
        utgst += toMinor(inv.utgstAmount || 0, currencyDecimals) * sign;
        cess += toMinor(inv.cessAmount || 0, currencyDecimals) * sign;
        total += toMinor(inv.totalAmount || 0, currencyDecimals) * sign;
        if (inv.isReverseCharge) rcmTaxable += taxBase;
    }

    return {
        taxableAmount: fromMinor(taxable, currencyDecimals),
        cgstAmount: fromMinor(cgst, currencyDecimals),
        sgstAmount: fromMinor(sgst, currencyDecimals),
        igstAmount: fromMinor(igst, currencyDecimals),
        utgstAmount: fromMinor(utgst, currencyDecimals),
        cessAmount: fromMinor(cess, currencyDecimals),
        totalAmount: fromMinor(total, currencyDecimals),
        reverseChargeTaxableAmount: fromMinor(rcmTaxable, currencyDecimals)
    };
}

/**
 * Build a structured e-invoicing readiness payload (IRP schema-shaped placeholder).
 * Does NOT submit to NIC/IRP — integrate a licensed GSP for live IRN generation.
 */
function buildEInvoicePayload({ invoice, supplier, buyer, items = [] }) {
    const docTypeMap = { INVOICE: 'INV', CREDIT_NOTE: 'CRN', DEBIT_NOTE: 'DBN' };
    return {
        Version: '1.1',
        TranDtls: {
            TaxSch: 'GST',
            SupTyp: invoice.supplyType === 'EXPORT' ? 'EXPWP' : invoice.supplyType === 'SEZ' ? 'SEZWP' : 'B2B',
            RegRev: invoice.isReverseCharge ? 'Y' : 'N'
        },
        DocDtls: {
            Typ: docTypeMap[String(invoice.documentType || 'INVOICE').toUpperCase()] || 'INV',
            No: invoice.invoiceNumber || '',
            Dt: invoice.billingPeriodEnd || invoice.dueDate || ''
        },
        SellerDtls: {
            Gstin: supplier?.gstin || '',
            LglNm: supplier?.legalName || supplier?.name || '',
            Addr1: supplier?.billingAddress || '',
            Stcd: supplier?.stateCode || invoice.supplierStateCode || ''
        },
        BuyerDtls: {
            Gstin: invoice.partyGstin || buyer?.gstin || 'URP',
            LglNm: invoice.partyLegalName || buyer?.legalName || buyer?.name || '',
            Pos: invoice.placeOfSupplyStateCode || buyer?.stateCode || '',
            Addr1: invoice.partyAddress || buyer?.billingAddress || '',
            Stcd: buyer?.stateCode || ''
        },
        ItemList: items.map((it, idx) => ({
            SlNo: String(idx + 1),
            PrdDesc: it.description || '',
            IsServc: 'Y',
            HsnCd: it.hsnSacCode || '',
            Qty: Number(it.quantity || 1),
            UnitPrice: Number(it.rate || it.amount || 0),
            AssAmt: Number(it.taxableAmount ?? it.amount ?? 0),
            GstRt: Number((Number(it.cgstRate || 0) + Number(it.sgstRate || 0) + Number(it.igstRate || 0) + Number(it.utgstRate || 0)).toFixed(4)),
            CgstAmt: Number(it.cgstAmount || 0),
            SgstAmt: Number(it.sgstAmount || 0),
            IgstAmt: Number(it.igstAmount || 0),
            CesAmt: Number(it.cessAmount || 0),
            TotItemVal: Number(it.lineTotal ?? it.amount ?? 0)
        })),
        ValDtls: {
            AssVal: Number(invoice.taxableAmount ?? invoice.subtotalAmount ?? invoice.totalAmount ?? 0),
            CgstVal: Number(invoice.cgstAmount || 0),
            SgstVal: Number(invoice.sgstAmount || 0),
            IgstVal: Number(invoice.igstAmount || 0),
            CesVal: Number(invoice.cessAmount || 0),
            RndOffAmt: Number(invoice.roundOffAmount || 0),
            TotInvVal: Number(invoice.totalAmount || 0)
        }
    };
}

module.exports = {
    determineSupplyType,
    selectEffectiveRule,
    lookupTaxRuleFromDb,
    calculateGst,
    selectEffectiveTdsSection,
    calculateTds,
    buildTaxSnapshot,
    summarizeGstInvoices,
    buildEInvoicePayload
};
