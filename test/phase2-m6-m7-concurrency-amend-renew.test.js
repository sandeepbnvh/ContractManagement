'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

async function reqJson(baseUrl, method, urlPath, body, headers = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('Phase 2 M6 & M7: Amend/Renew guards and concurrent payment reversal safety', () => {
    let server, baseUrl, adminH;
    let ccId, cciId, cpoId, ciId, payId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        require('../srv/server');
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        const custBpId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        cciId = cds.utils.uuid();
        cpoId = cds.utils.uuid();
        ciId = cds.utils.uuid();
        payId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: custBpId, bpNumber: 'CUST-M6', name: 'Cust M6', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-M6', customer_ID: custBpId, totalValue: 100000,
            startDate: '2026-01-01', endDate: '2026-12-31', currency_code: 'INR', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: cciId, contract_ID: ccId, itemNumber: '10', billingModel: 'FIXED_PRICE', targetValue: 100000, currency_code: 'INR'
        });
        await INSERT.into(db.CustomerPOs).entries({
            ID: cpoId, poNumber: 'CPO-M6', customerContract_ID: ccId, date: '2026-02-01', status_code: 'APPROVED'
        });
        await INSERT.into(db.CustomerPOItems).entries({
            ID: cds.utils.uuid(), po_ID: cpoId, itemNumber: '10', poType_code: 'FIXED_PRICE', allocatedAmount: 60000, currency_code: 'INR'
        });
        await INSERT.into(db.CustomerInvoices).entries({
            ID: ciId, invoiceNumber: 'IVC-M6', customer_ID: custBpId, customerContract_ID: ccId,
            totalAmount: 40000, subtotalAmount: 40000, taxableAmount: 40000, paidAmount: 25000, outstandingAmount: 15000,
            currency_code: 'INR', dueDate: '2026-05-01', status_code: 'PARTIALLY_PAID'
        });
        await INSERT.into(db.Payments).entries({
            ID: payId, invoiceType: 'CUSTOMER', invoiceId: ciId, paymentDate: '2026-04-01',
            amount: 25000, tdsAmount: 0, netAmount: 25000, currency_code: 'INR', status: 'POSTED'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'm6_admin', password: hashPassword('StrongAdmin!2026'),
            email: 'a@t.local', userType_code: 'ADMIN', isApproved: true
        });
        const lr = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'm6_admin', password: 'StrongAdmin!2026' });
        adminH = { Authorization: `Bearer ${lr.data.token}` };
    });

    after(() => {
        if (server) server.close();
    });

    it('M7: blocks amend below allocated PO or billed invoice amount', async () => {
        const res = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.amend`, {
            effectiveDate: '2026-06-01',
            newTotalValue: 50000, // Below 60,000 PO allocation!
            reason: 'Reduce value'
        }, adminH);
        assert.strictEqual(res.status, 409, `Expected 409 when amending below allocated PO amount, got ${res.status}`);
    });

    it('M7: blocks running renew twice on the same contract', async () => {
        const r1 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.renew`, {
            newStartDate: '2027-01-01',
            newEndDate: '2027-12-31',
            reason: 'Annual renewal'
        }, adminH);
        assert.strictEqual(r1.status, 200, `First renew should succeed, got ${r1.status}`);

        const r2 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.renew`, {
            newStartDate: '2027-01-01',
            newEndDate: '2027-12-31',
            reason: 'Duplicate renewal'
        }, adminH);
        assert.strictEqual(r2.status, 409, `Second renew on same contract must return 409, got ${r2.status}`);
    });

    it('M6: concurrent reversePayment calls only reverse the payment once', async () => {
        const [a, b] = await Promise.all([
            reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${ciId})/BillingService.reversePayment`, { paymentId: payId, reason: 'Concurrent rev 1' }, adminH),
            reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${ciId})/BillingService.reversePayment`, { paymentId: payId, reason: 'Concurrent rev 2' }, adminH)
        ]);
        const statuses = [a.status, b.status].sort();
        assert.deepStrictEqual(statuses, [200, 409], `Expected one 200 and one 409, got ${JSON.stringify(statuses)}`);

        const inv = await reqJson(baseUrl, 'GET', `/odata/v4/billing/CustomerInvoices(${ciId})`, undefined, adminH);
        assert.strictEqual(Number(inv.data.paidAmount), 0);
        assert.strictEqual(Number(inv.data.outstandingAmount), 40000);
    });
});
