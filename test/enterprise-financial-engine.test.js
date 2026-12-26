'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    toMinor,
    fromMinor,
    mulDecimal,
    percentOfMinor,
    roundToWholeUnit,
    computeLineItem,
    reconcileInvoice,
    computePaymentAllocation,
    assertSameCurrency,
    groupByCurrency,
    sumExact,
    getIndianFiscalYear
} = require('../srv/lib/financial-engine');

describe('Enterprise Financial Engine (BigInt Decimal-Safe)', () => {
    it('eliminates IEEE-754 floating-point drift (0.1 + 0.2 === 0.30)', () => {
        assert.equal(sumExact(['0.1', '0.2']), '0.30');
        assert.equal(sumExact([0.1, 0.2]), '0.30');
        assert.equal(fromMinor(mulDecimal('19.99', '3')), '59.97');
    });

    it('rounds HALF_UP accurately', () => {
        assert.equal(fromMinor(toMinor('100.005', 2)), '100.01');
        assert.equal(fromMinor(toMinor('100.004', 2)), '100.00');
        assert.equal(fromMinor(percentOfMinor(toMinor('333.33', 2), '18')), '60.00');
    });

    it('computes whole-unit round-off adjustment', () => {
        const up = roundToWholeUnit(toMinor('1000.60', 2), 2);
        assert.equal(fromMinor(up.roundedMinor), '1001.00');
        assert.equal(fromMinor(up.roundOffMinor), '0.40');

        const down = roundToWholeUnit(toMinor('1000.40', 2), 2);
        assert.equal(fromMinor(down.roundedMinor), '1000.00');
        assert.equal(fromMinor(down.roundOffMinor), '-0.40');
    });

    it('validates line items and rejects negative/zero values', () => {
        const line = computeLineItem({ quantity: '12.5', rate: '1200.00', discountAmount: '500.00' });
        assert.equal(line.gross, '15000.00');
        assert.equal(line.net, '14500.00');

        assert.throws(() => computeLineItem({ quantity: 0, rate: 100 }), /greater than zero/);
        assert.throws(() => computeLineItem({ quantity: -1, rate: 100 }), /greater than zero/);
        assert.throws(() => computeLineItem({ quantity: 1, rate: -10 }), /negative/);
        assert.throws(() => computeLineItem({ quantity: 1, rate: 100, discountAmount: 150 }), /exceed gross/);
    });

    it('reconciles invoice totals exactly and rejects mismatch', () => {
        const res = reconcileInvoice({
            items: [
                { quantity: '10', rate: '100.00', amount: '1000.00' },
                { quantity: '5', rate: '200.00', amount: '1000.00' }
            ],
            headerDiscount: '100.00',
            taxAmount: '342.00',
            roundOffAmount: '0.00',
            expectedTotal: '2242.00'
        });
        assert.equal(res.subtotal, '2000.00');
        assert.equal(res.taxable, '1900.00');
        assert.equal(res.grandTotal, '2242.00');

        assert.throws(() => reconcileInvoice({
            items: [{ quantity: '1', rate: '100.00', amount: '100.00' }],
            taxAmount: '18.00',
            expectedTotal: '118.01'
        }), /does not match calculated total/);
    });

    it('enforces zero-tolerance payment allocation including TDS', () => {
        const partial = computePaymentAllocation({
            invoiceTotal: '1180.00',
            alreadyPaid: '0.00',
            paymentAmount: '500.00',
            tdsAmount: '100.00'
        });
        assert.equal(partial.newPaid, '600.00');
        assert.equal(partial.outstandingAfter, '580.00');
        assert.equal(partial.nextStatus, 'PARTIALLY_PAID');

        const full = computePaymentAllocation({
            invoiceTotal: '1180.00',
            alreadyPaid: '600.00',
            paymentAmount: '580.00'
        });
        assert.equal(full.outstandingAfter, '0.00');
        assert.equal(full.nextStatus, 'PAID');

        // Zero tolerance: even 0.01 overpayment MUST fail
        assert.throws(() => computePaymentAllocation({
            invoiceTotal: '1180.00',
            alreadyPaid: '600.00',
            paymentAmount: '580.01'
        }), /exceeds outstanding balance/);
    });

    it('guards against mixing currencies and groups safely by currency', () => {
        assert.doesNotThrow(() => assertSameCurrency('INR', 'inr'));
        assert.throws(() => assertSameCurrency('INR', 'USD', 'Invoice currency'), /Mixing currencies is not allowed/);

        const grouped = groupByCurrency([
            { totalAmount: '1000.10', currency_code: 'INR' },
            { totalAmount: '2000.20', currency_code: 'INR' },
            { totalAmount: '500.00', currency_code: 'USD' }
        ]);
        assert.deepEqual(grouped, { INR: '3000.30', USD: '500.00' });
    });

    it('calculates Indian Financial Year (Apr–Mar)', () => {
        assert.equal(getIndianFiscalYear('2026-03-31'), '2025-26');
        assert.equal(getIndianFiscalYear('2026-04-01'), '2026-27');
        assert.equal(getIndianFiscalYear('2026-12-26'), '2026-27');
    });
});
