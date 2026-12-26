'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    determineSupplyType,
    selectEffectiveRule,
    calculateGst,
    selectEffectiveTdsSection,
    calculateTds,
    buildTaxSnapshot,
    summarizeGstInvoices,
    buildEInvoicePayload
} = require('../srv/lib/tax-engine');

// Test-only configurable rules (application code contains ZERO hardcoded rates)
const SAMPLE_RULES = [
    {
        ID: 'r-intra-old',
        taxCode: 'GST_18',
        supplyType: 'INTRA_STATE',
        cgstRate: 6, sgstRate: 6, igstRate: 0, utgstRate: 0, cessRate: 0,
        effectiveFrom: '2024-01-01', effectiveTo: '2025-03-31', isActive: true
    },
    {
        ID: 'r-intra-new',
        taxCode: 'GST_18',
        supplyType: 'INTRA_STATE',
        cgstRate: 9, sgstRate: 9, igstRate: 0, utgstRate: 0, cessRate: 0,
        effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true
    },
    {
        ID: 'r-ut',
        taxCode: 'GST_18',
        supplyType: 'UT',
        cgstRate: 9, sgstRate: 0, igstRate: 0, utgstRate: 9, cessRate: 0,
        effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true
    },
    {
        ID: 'r-inter-cess',
        taxCode: 'GST_18_CESS',
        supplyType: 'INTER_STATE',
        cgstRate: 0, sgstRate: 0, igstRate: 18, utgstRate: 0, cessRate: 1,
        effectiveFrom: '2025-04-01', effectiveTo: null, isActive: true
    }
];

const SAMPLE_TDS = [
    {
        sectionCode: '194J',
        entityType: 'ALL',
        rate: 10,
        noPanRate: 20,
        singleThreshold: 30000,
        annualThreshold: 30000,
        effectiveFrom: '2025-04-01',
        effectiveTo: null,
        isActive: true
    }
];

describe('Enterprise Configurable Indian GST & TDS Engine', () => {
    it('determines supply type accurately', () => {
        assert.equal(determineSupplyType({ supplierStateCode: '29', placeOfSupplyStateCode: '29' }), 'INTRA_STATE');
        assert.equal(determineSupplyType({ supplierStateCode: '29', placeOfSupplyStateCode: '27' }), 'INTER_STATE');
        assert.equal(determineSupplyType({ supplierStateCode: '04', placeOfSupplyStateCode: '04', isPlaceOfSupplyUT: true }), 'UT');
        assert.equal(determineSupplyType({ isExport: true }), 'EXPORT');
        assert.equal(determineSupplyType({ isSez: true }), 'SEZ');
    });

    it('resolves effective-dated rules and rejects missing rules (no hardcoded fallback)', () => {
        const oldRule = selectEffectiveRule(SAMPLE_RULES, { taxCode: 'GST_18', supplyType: 'INTRA_STATE', invoiceDate: '2025-03-31' });
        assert.equal(oldRule.ID, 'r-intra-old');

        const newRule = selectEffectiveRule(SAMPLE_RULES, { taxCode: 'GST_18', supplyType: 'INTRA_STATE', invoiceDate: '2025-04-01' });
        assert.equal(newRule.ID, 'r-intra-new');

        assert.throws(
            () => selectEffectiveRule(SAMPLE_RULES, { taxCode: 'MISSING', supplyType: 'INTRA_STATE', invoiceDate: '2026-01-01' }),
            /No active TaxRule found/
        );
    });

    it('calculates CGST+SGST, CGST+UTGST, IGST+Cess (exclusive & inclusive)', () => {
        const intra = calculateGst({ amount: '1000.00', rule: SAMPLE_RULES[1] });
        assert.equal(intra.cgstAmount, '90.00');
        assert.equal(intra.sgstAmount, '90.00');
        assert.equal(intra.totalTaxAmount, '180.00');
        assert.equal(intra.totalAmount, '1180.00');

        const inclusive = calculateGst({ amount: '1180.00', rule: SAMPLE_RULES[1], isTaxInclusive: true });
        assert.equal(inclusive.taxableAmount, '1000.00');
        assert.equal(inclusive.cgstAmount, '90.00');
        assert.equal(inclusive.sgstAmount, '90.00');
        assert.equal(inclusive.totalAmount, '1180.00');

        const ut = calculateGst({ amount: '1000.00', rule: SAMPLE_RULES[2] });
        assert.equal(ut.cgstAmount, '90.00');
        assert.equal(ut.utgstAmount, '90.00');

        const inter = calculateGst({ amount: '1000.00', rule: SAMPLE_RULES[3] });
        assert.equal(inter.igstAmount, '180.00');
        assert.equal(inter.cessAmount, '10.00');
        assert.equal(inter.totalAmount, '1190.00');
    });

    it('handles exempt, nil-rated, zero-rated, reverse charge, and credit notes', () => {
        for (const t of ['EXEMPT', 'NIL_RATED', 'ZERO_RATED', 'NON_GST']) {
            const res = calculateGst({ amount: '1000.00', taxability: t });
            assert.equal(res.totalTaxAmount, '0.00');
            assert.equal(res.totalAmount, '1000.00');
        }

        // Reverse charge: tax computed for liability, NOT added to supplier invoice payable
        const rcm = calculateGst({ amount: '1000.00', rule: SAMPLE_RULES[1], isReverseCharge: true });
        assert.equal(rcm.totalTaxAmount, '180.00');
        assert.equal(rcm.invoiceTaxAddedAmount, '0.00');
        assert.equal(rcm.totalAmount, '1000.00');

        // Credit note reporting sign inversion
        const crn = calculateGst({ amount: '1000.00', rule: SAMPLE_RULES[1], documentType: 'CREDIT_NOTE' });
        assert.equal(crn.reportingSign, -1);
    });

    it('calculates TDS with threshold, missing PAN higher rate, and lower-deduction certificate', () => {
        const sec = selectEffectiveTdsSection(SAMPLE_TDS, { sectionCode: '194J', invoiceDate: '2026-05-01' });

        // Below threshold
        const below = calculateTds({
            vendor: { isTdsApplicable: true, pan: 'ABCDE1234F' },
            tdsSection: sec,
            baseAmount: '20000.00',
            grossPayableAmount: '23600.00',
            invoiceDate: '2026-05-01'
        });
        assert.equal(below.applicable, false);
        assert.equal(below.tdsAmount, '0.00');

        // Above threshold with PAN
        const std = calculateTds({
            vendor: { isTdsApplicable: true, pan: 'ABCDE1234F' },
            tdsSection: sec,
            baseAmount: '50000.00',
            grossPayableAmount: '59000.00',
            invoiceDate: '2026-05-01'
        });
        assert.equal(std.applicable, true);
        assert.equal(std.rate, 10);
        assert.equal(std.tdsAmount, '5000.00');
        assert.equal(std.netPayableAmount, '54000.00');

        // Missing PAN -> configured noPanRate (20%)
        const noPan = calculateTds({
            vendor: { isTdsApplicable: true, pan: null },
            tdsSection: sec,
            baseAmount: '50000.00',
            grossPayableAmount: '59000.00',
            invoiceDate: '2026-05-01'
        });
        assert.equal(noPan.rate, 20);
        assert.equal(noPan.tdsAmount, '10000.00');

        // Valid lower-deduction certificate overrides standard rate
        const lowCert = calculateTds({
            vendor: { isTdsApplicable: true, pan: 'ABCDE1234F', tdsLowerCertNo: 'CERT-1', tdsLowerCertRate: 2, tdsLowerCertValidTo: '2026-12-31' },
            tdsSection: sec,
            baseAmount: '50000.00',
            grossPayableAmount: '59000.00',
            invoiceDate: '2026-05-01'
        });
        assert.equal(lowCert.rate, 2);
        assert.equal(lowCert.tdsAmount, '1000.00');
    });

    it('creates immutable tax snapshot, GST summary, and e-invoice readiness payload', () => {
        const gst = calculateGst({ amount: '1000.00', rule: SAMPLE_RULES[1] });
        const snap = JSON.parse(buildTaxSnapshot({
            rule: SAMPLE_RULES[1],
            gstResult: gst,
            hsnSacCode: '998313',
            supplierStateCode: '29',
            placeOfSupplyStateCode: '29'
        }));
        assert.equal(snap.rates.cgst, 9);
        assert.equal(snap.amounts.total, '1180.00');
        assert.equal(snap.hsnSacCode, '998313');

        const summary = summarizeGstInvoices([
            { documentType: 'INVOICE', taxableAmount: '1000.00', cgstAmount: '90.00', sgstAmount: '90.00', totalAmount: '1180.00' },
            { documentType: 'CREDIT_NOTE', taxableAmount: '200.00', cgstAmount: '18.00', sgstAmount: '18.00', totalAmount: '236.00' }
        ]);
        assert.equal(summary.taxableAmount, '800.00');
        assert.equal(summary.cgstAmount, '72.00');
        assert.equal(summary.totalAmount, '944.00');

        const eInv = buildEInvoicePayload({
            invoice: { documentType: 'INVOICE', invoiceNumber: 'IVC20260001', supplyType: 'INTRA_STATE', taxableAmount: '1000.00', cgstAmount: '90.00', sgstAmount: '90.00', totalAmount: '1180.00' },
            supplier: { gstin: '29ABCDE1234F1Z5', legalName: 'Demo Seller Pvt Ltd', stateCode: '29' },
            buyer: { gstin: '29FGHIJ5678K1Z2', legalName: 'Demo Buyer Pvt Ltd', stateCode: '29' },
            items: [{ description: 'Consulting', hsnSacCode: '998313', quantity: 10, rate: 100, taxableAmount: 1000, cgstRate: 9, sgstRate: 9, cgstAmount: 90, sgstAmount: 90, lineTotal: 1180 }]
        });
        assert.equal(eInv.Version, '1.1');
        assert.equal(eInv.DocDtls.Typ, 'INV');
        assert.equal(eInv.ValDtls.TotInvVal, 1180);
    });
});
