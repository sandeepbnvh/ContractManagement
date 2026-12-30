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

describe('Phase 2 M4 & M5: Block cancel on paid/part-paid OVERDUE invoices, support credit notes, and merge PATCH on draft invoices', () => {
    let server, baseUrl, adminH;
    let custBpId, ccId, cciId, draftInvId, overduePaidInvId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        require('../srv/server');
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        custBpId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        cciId = cds.utils.uuid();
        draftInvId = cds.utils.uuid();
        overduePaidInvId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: custBpId, bpNumber: 'CUST-M4', name: 'Cust M4', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-M4', customer_ID: custBpId, totalValue: 200000, currency_code: 'INR', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: cciId, contract_ID: ccId, itemNumber: '10', billingModel: 'FIXED_PRICE', targetValue: 200000, currency_code: 'INR'
        });
        await INSERT.into(db.CustomerInvoices).entries([
            {
                ID: draftInvId, invoiceNumber: 'IVC-M4-DRAFT', customer_ID: custBpId, customerContract_ID: ccId,
                totalAmount: 10000, subtotalAmount: 10000, taxableAmount: 10000, outstandingAmount: 10000,
                currency_code: 'INR', dueDate: '2026-05-01', status_code: 'DRAFT'
            },
            {
                ID: overduePaidInvId, invoiceNumber: 'IVC-M4-OVER', customer_ID: custBpId, customerContract_ID: ccId,
                totalAmount: 20000, subtotalAmount: 20000, taxableAmount: 20000, paidAmount: 5000, outstandingAmount: 15000,
                currency_code: 'INR', dueDate: '2026-01-01', status_code: 'OVERDUE'
            }
        ]);
        await INSERT.into(db.CustomerInvoiceItems).entries([
            { ID: cds.utils.uuid(), invoice_ID: draftInvId, itemNumber: '10', amount: 10000, customerContractItem_ID: cciId },
            { ID: cds.utils.uuid(), invoice_ID: overduePaidInvId, itemNumber: '10', amount: 20000, customerContractItem_ID: cciId }
        ]);
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'm4_admin', password: hashPassword('StrongAdmin!2026'),
            email: 'a@t.local', userType_code: 'ADMIN', isApproved: true
        });
        const lr = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'm4_admin', password: 'StrongAdmin!2026' });
        adminH = { Authorization: `Bearer ${lr.data.token}` };
    });

    after(() => {
        if (server) server.close();
    });

    it('M4: blocks cancelling an OVERDUE invoice that has paidAmount > 0 and allows creating a CREDIT_NOTE against it', async () => {
        const cancelRes = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${overduePaidInvId})/BillingService.cancel`, {
            reason: 'Try cancel paid overdue'
        }, adminH);
        assert.strictEqual(cancelRes.status, 409, `Expected 409 when cancelling paid OVERDUE invoice, got ${cancelRes.status}`);

        const cnRes = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            documentType: 'CREDIT_NOTE',
            originalInvoice_ID: overduePaidInvId,
            customer_ID: custBpId,
            customerContract_ID: ccId,
            currency_code: 'INR',
            dueDate: '2026-05-15',
            totalAmount: 5000,
            items: [{ itemNumber: '10', description: 'Credit adjustment', amount: 5000, customerContractItem_ID: cciId }]
        }, adminH);
        assert.strictEqual(cnRes.status, 201, `Expected 201 for CREDIT_NOTE, got ${cnRes.status}: ${JSON.stringify(cnRes.data)}`);
        assert.strictEqual(cnRes.data.documentType, 'CREDIT_NOTE');
    });

    it('M5: PATCH on a DRAFT invoice merges with stored record so partial field updates succeed', async () => {
        const patchRes = await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/CustomerInvoices(${draftInvId})`, {
            dueDate: '2026-06-15'
        }, adminH);
        assert.strictEqual(patchRes.status, 200, `Expected 200 on partial PATCH to DRAFT invoice, got ${patchRes.status}: ${JSON.stringify(patchRes.data)}`);
        assert.strictEqual(patchRes.data.dueDate, '2026-06-15');
    });
});
