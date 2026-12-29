'use strict';

/**
 * Decimal-safe financial arithmetic engine powered by decimal.js (ROUND_HALF_UP)
 * and BigInt minor-unit APIs for exact monetary calculations.
 */

const Decimal = require('decimal.js');
const { throwBadRequest } = require('./errors');

const MoneyDecimal = Decimal.clone({ precision: 34, rounding: Decimal.ROUND_HALF_UP });
const ZERO = 0n;
const pow10 = (decimals) => 10n ** BigInt(decimals);

function toDecimalInput(value) {
    if (typeof value === 'bigint') return value.toString();
    if (value === null || value === undefined || value === '') return '0';
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throwBadRequest(`Invalid monetary value: ${value}`);
        }
        return String(value);
    }
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed === '') return '0';
        if (!/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
            throwBadRequest(`Invalid decimal format: "${trimmed}"`);
        }
        return trimmed;
    }
    throwBadRequest(`Unsupported monetary value type: ${typeof value}`);
}

/**
 * Round a BigInt ratio (numerator / denominator) using HALF_UP (commercial rounding away from zero).
 * denominator MUST be > 0n.
 */
function divRoundHalfUp(numerator, denominator) {
    if (denominator <= 0n) throwBadRequest('Denominator must be positive.');
    const res = new MoneyDecimal(BigInt(numerator).toString())
        .div(new MoneyDecimal(BigInt(denominator).toString()))
        .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
        .toFixed(0);
    return BigInt(res);
}

/**
 * Parse a decimal value into a scaled BigInt integer with `decimals` fractional digits.
 * Rejects NaN, Infinity, malformed strings, and rounds extra decimal places via HALF_UP.
 */
function toMinor(value, decimals = 2) {
    if (typeof value === 'bigint') return value;
    const str = toDecimalInput(value);
    const scale = new MoneyDecimal(10).pow(decimals);
    const scaled = new MoneyDecimal(str)
        .mul(scale)
        .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
        .toFixed(0);
    return BigInt(scaled);
}

/**
 * Format a BigInt minor-unit value back to a fixed-scale decimal string (e.g. "123.45").
 */
function fromMinor(minor, decimals = 2) {
    const val = BigInt(minor);
    const scale = new MoneyDecimal(10).pow(decimals);
    const formatted = new MoneyDecimal(val.toString()).div(scale).toFixed(decimals);
    return formatted === `-0.${'0'.repeat(decimals)}` || formatted === '-0' ? formatted.slice(1) : formatted;
}

/**
 * Return decimal-rounded JS Number ONLY for CAP/OData serialization if required.
 * Never perform further arithmetic on the returned Number.
 */
function toDecimalNumber(minor, decimals = 2) {
    return Number(fromMinor(minor, decimals));
}

function addMinor(...values) {
    return values.reduce((acc, v) => acc + BigInt(v), 0n);
}

function subMinor(a, b) {
    return BigInt(a) - BigInt(b);
}

/**
 * Multiply quantity (e.g. scale 4) by rate (e.g. scale 4) and round to `outDecimals` (default 2).
 */
function mulDecimal(a, b, outDecimals = 2) {
    const prod = new MoneyDecimal(toDecimalInput(a)).mul(new MoneyDecimal(toDecimalInput(b)));
    return toMinor(prod.toFixed(outDecimals, Decimal.ROUND_HALF_UP), outDecimals);
}

/**
 * Compute percentage of a minor-unit amount: amount * (ratePercent / 100), rounded HALF_UP.
 */
function percentOfMinor(amountMinor, ratePercent) {
    const res = new MoneyDecimal(BigInt(amountMinor).toString())
        .mul(new MoneyDecimal(toDecimalInput(ratePercent)))
        .div(100)
        .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
        .toFixed(0);
    return BigInt(res);
}

/**
 * Compute Indian Rupee (or generic whole-unit) round-off adjustment.
 * Returns { roundedMinor, roundOffMinor } where roundedMinor = originalMinor + roundOffMinor.
 */
function roundToWholeUnit(minor, decimals = 2) {
    const unit = 10n ** BigInt(decimals);
    const roundedUnits = divRoundHalfUp(BigInt(minor), unit);
    const roundedMinor = roundedUnits * unit;
    return {
        roundedMinor,
        roundOffMinor: roundedMinor - BigInt(minor)
    };
}

/**
 * Compute a single invoice line item in minor units.
 */
function computeLineItem({
    quantity,
    rate,
    discountAmount = 0,
    currencyDecimals = 2
}) {
    const qtyMinor = toMinor(quantity, 4);
    const rateMinor = toMinor(rate, 4);
    if (qtyMinor <= 0n) throwBadRequest('Line item quantity must be greater than zero.');
    if (rateMinor < 0n) throwBadRequest('Line item rate cannot be negative.');

    const grossMinor = mulDecimal(quantity, rate, currencyDecimals, 4);
    const discountMinor = toMinor(discountAmount, currencyDecimals);
    if (discountMinor < 0n) throwBadRequest('Line item discount cannot be negative.');
    if (discountMinor > grossMinor) {
        throwBadRequest('Line item discount cannot exceed gross line amount.');
    }

    const netMinor = grossMinor - discountMinor;
    return {
        grossMinor,
        discountMinor,
        netMinor,
        gross: fromMinor(grossMinor, currencyDecimals),
        discount: fromMinor(discountMinor, currencyDecimals),
        net: fromMinor(netMinor, currencyDecimals)
    };
}

/**
 * Reconcile invoice header total against line items, tax, discount, and optional round-off.
 * No floating-point tolerance is used — exact minor-unit equality is enforced.
 */
function reconcileInvoice({
    items = [],
    headerDiscount = 0,
    taxAmount = 0,
    roundOffAmount = 0,
    expectedTotal = null,
    currencyDecimals = 2
}) {
    let subtotalMinor = ZERO;
    let lineDiscountMinor = ZERO;

    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        let lineNetMinor;
        if (it.quantity !== undefined && it.quantity !== null && it.rate !== undefined && it.rate !== null) {
            const calc = computeLineItem({
                quantity: it.quantity,
                rate: it.rate,
                discountAmount: it.discountAmount || 0,
                currencyDecimals
            });
            if (it.amount !== undefined && it.amount !== null) {
                const supplied = toMinor(it.amount, currencyDecimals);
                if (supplied !== calc.netMinor && supplied !== calc.grossMinor) {
                    throwBadRequest(
                        `Invoice line ${i + 1} amount (${fromMinor(supplied, currencyDecimals)}) does not match quantity × rate (${fromMinor(calc.grossMinor, currencyDecimals)}).`
                    );
                }
            }
            lineNetMinor = calc.netMinor;
            lineDiscountMinor += calc.discountMinor;
        } else {
            lineNetMinor = toMinor(it.amount, currencyDecimals);
            if (lineNetMinor < 0n) {
                throwBadRequest(`Invoice line ${i + 1} amount cannot be negative.`);
            }
        }
        subtotalMinor += lineNetMinor;
    }

    const headerDiscountMinor = toMinor(headerDiscount, currencyDecimals);
    if (headerDiscountMinor < 0n) throwBadRequest('Header discount cannot be negative.');
    if (headerDiscountMinor > subtotalMinor) {
        throwBadRequest('Header discount cannot exceed invoice subtotal.');
    }

    const taxableMinor = subtotalMinor - headerDiscountMinor;
    const taxMinor = toMinor(taxAmount, currencyDecimals);
    if (taxMinor < 0n) throwBadRequest('Tax amount cannot be negative.');

    const roundOffMinor = toMinor(roundOffAmount, currencyDecimals);
    const grandTotalMinor = taxableMinor + taxMinor + roundOffMinor;

    if (expectedTotal !== null && expectedTotal !== undefined) {
        const expMinor = toMinor(expectedTotal, currencyDecimals);
        if (expMinor !== grandTotalMinor) {
            throwBadRequest(
                `Invoice total (${fromMinor(expMinor, currencyDecimals)}) does not match calculated total (${fromMinor(grandTotalMinor, currencyDecimals)}).`
            );
        }
    }

    return {
        subtotalMinor,
        discountMinor: lineDiscountMinor + headerDiscountMinor,
        taxableMinor,
        taxMinor,
        roundOffMinor,
        grandTotalMinor,
        subtotal: fromMinor(subtotalMinor, currencyDecimals),
        discount: fromMinor(lineDiscountMinor + headerDiscountMinor, currencyDecimals),
        taxable: fromMinor(taxableMinor, currencyDecimals),
        tax: fromMinor(taxMinor, currencyDecimals),
        roundOff: fromMinor(roundOffMinor, currencyDecimals),
        grandTotal: fromMinor(grandTotalMinor, currencyDecimals)
    };
}

/**
 * Validate and allocate a payment against an invoice in exact minor units.
 * Zero tolerance: refuses even 0.01 overpayment.
 */
function computePaymentAllocation({
    invoiceTotal,
    alreadyPaid = 0,
    paymentAmount,
    tdsAmount = 0,
    currencyDecimals = 2
}) {
    const totalMinor = toMinor(invoiceTotal, currencyDecimals);
    const paidMinor = toMinor(alreadyPaid, currencyDecimals);
    const payMinor = toMinor(paymentAmount, currencyDecimals);
    const tdsMinor = toMinor(tdsAmount, currencyDecimals);

    if (totalMinor <= 0n) throwBadRequest('Invoice total must be greater than zero.');
    if (payMinor <= 0n) throwBadRequest('Payment amount must be greater than zero.');
    if (tdsMinor < 0n) throwBadRequest('TDS amount cannot be negative.');

    const settlementMinor = payMinor + tdsMinor;
    const outstandingBeforeMinor = totalMinor - paidMinor;

    if (outstandingBeforeMinor <= 0n) {
        throwBadRequest('Invoice is already fully paid.');
    }
    if (settlementMinor > outstandingBeforeMinor) {
        throwBadRequest(
            `Payment (${fromMinor(settlementMinor, currencyDecimals)}) exceeds outstanding balance (${fromMinor(outstandingBeforeMinor, currencyDecimals)}).`
        );
    }

    const newPaidMinor = paidMinor + settlementMinor;
    const outstandingAfterMinor = totalMinor - newPaidMinor;
    const nextStatus = outstandingAfterMinor === 0n ? 'PAID' : 'PARTIALLY_PAID';

    return {
        totalMinor,
        paidBeforeMinor: paidMinor,
        paymentMinor: payMinor,
        tdsMinor,
        settlementMinor,
        newPaidMinor,
        outstandingAfterMinor,
        newPaid: fromMinor(newPaidMinor, currencyDecimals),
        outstandingAfter: fromMinor(outstandingAfterMinor, currencyDecimals),
        nextStatus
    };
}

/**
 * Assert two currencies match (case-insensitive ISO 4217 code).
 */
function assertSameCurrency(expected, actual, contextLabel = 'Currency') {
    const exp = String(expected || '').trim().toUpperCase();
    const act = String(actual || '').trim().toUpperCase();
    if (!exp || !act) return;
    if (exp !== act) {
        throwBadRequest(`${contextLabel} mismatch: expected '${exp}' but got '${act}'. Mixing currencies is not allowed.`);
    }
}

/**
 * Group rows by currency code and sum amounts safely in BigInt minor units.
 * Returns { INR: "1000.00", USD: "500.00", ... }
 */
function groupByCurrency(rows, amountField = 'totalAmount', currencyField = 'currency_code', decimals = 2) {
    const buckets = new Map();
    for (const row of rows || []) {
        const cur = String(row[currencyField] || 'UNKNOWN').trim().toUpperCase();
        const minor = toMinor(row[amountField] || 0, decimals);
        buckets.set(cur, (buckets.get(cur) || 0n) + minor);
    }
    const result = {};
    for (const [cur, minor] of buckets.entries()) {
        result[cur] = fromMinor(minor, decimals);
    }
    return result;
}

/**
 * Sum an array of decimal values exactly in minor units and return a formatted string.
 */
function sumExact(values, decimals = 2) {
    let total = 0n;
    for (const v of values || []) {
        total += toMinor(v || 0, decimals);
    }
    return fromMinor(total, decimals);
}

/**
 * Compute Indian Financial Year string (April 1 – March 31) for a YYYY-MM-DD date.
 * Example: '2026-04-01' -> '2026-27', '2026-03-31' -> '2025-26'.
 */
function getIndianFiscalYear(dateStr) {
    const d = dateStr ? String(dateStr).slice(0, 10) : new Date().toISOString().slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const startYear = month >= 4 ? year : year - 1;
    const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
    return `${startYear}-${endYearShort}`;
}

module.exports = {
    pow10,
    divRoundHalfUp,
    toMinor,
    fromMinor,
    toDecimalNumber,
    addMinor,
    subMinor,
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
};
