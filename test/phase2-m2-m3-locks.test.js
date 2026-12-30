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

describe('Phase 2 M2 & M3: Lock SUBMITTED/APPROVED contracts and child items of non-editable parents', () => {
    let server, baseUrl, adminH;
    let ccId, cciId, cpoId, cpoiId, ciId, ciiId;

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
        cpoiId = cds.utils.uuid();
        ciId = cds.utils.uuid();
        ciiId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: custBpId, bpNumber: 'CUST-M2', name: 'Cust M2', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-M2', customer_ID: custBpId, totalValue: 100000, currency_code: 'INR', status_code: 'SUBMITTED'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: cciId, contract_ID: ccId, itemNumber: '10', billingModel: 'FIXED_PRICE', targetValue: 100000, currency_code: 'INR'
        });
        await INSERT.into(db.CustomerPOs).entries({
            ID: cpoId, poNumber: 'CPO-M2', customerContract_ID: ccId, date: '2026-04-01', status_code: 'APPROVED'
        });
        await INSERT.into(db.CustomerPOItems).entries({
            ID: cpoiId, po_ID: cpoId, itemNumber: '10', poType_code: 'FIXED_PRICE', allocatedAmount: 50000, currency_code: 'INR'
        });
        await INSERT.into(db.CustomerInvoices).entries({
            ID: ciId, invoiceNumber: 'IVC-M2', customer_ID: custBpId, customerContract_ID: ccId,
            totalAmount: 10000, outstandingAmount: 10000, currency_code: 'INR', dueDate: '2026-05-01', status_code: 'SENT'
        });
        await INSERT.into(db.CustomerInvoiceItems).entries({
            ID: ciiId, invoice_ID: ciId, itemNumber: '10', amount: 10000, customerContractItem_ID: cciId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'm2_admin', password: hashPassword('StrongAdmin!2026'),
            email: 'a@t.local', userType_code: 'ADMIN', isApproved: true
        });
        const lr = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'm2_admin', password: 'StrongAdmin!2026' });
        adminH = { Authorization: `Bearer ${lr.data.token}` };
    });

    after(() => {
        if (server) server.close();
    });

    it('M3: blocks editing locked fields on SUBMITTED and APPROVED contracts', async () => {
        const patchSub = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/CustomerContracts(${ccId})`, {
            totalValue: 999999
        }, adminH);
        assert.strictEqual(patchSub.status, 403, `Expected 403 on SUBMITTED contract PATCH, got ${patchSub.status}`);

        const appRes = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.approve`, {}, adminH);
        assert.strictEqual(appRes.status, 200);

        const patchApp = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/CustomerContracts(${ccId})`, {
            totalValue: 888888
        }, adminH);
        assert.strictEqual(patchApp.status, 403, `Expected 403 on APPROVED contract PATCH, got ${patchApp.status}`);
    });

    it('M2: blocks creating, updating, or deleting ContractItems, POItems, and InvoiceItems when parent is locked', async () => {
        const patchCci = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/CustomerContractItems(${cciId})`, {
            targetValue: 200000
        }, adminH);
        assert.strictEqual(patchCci.status, 403, `Expected 403 on locked CustomerContractItems PATCH, got ${patchCci.status}`);

        const patchPoi = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/CustomerPOItems(${cpoiId})`, {
            allocatedAmount: 90000
        }, adminH);
        assert.strictEqual(patchPoi.status, 403, `Expected 403 on locked CustomerPOItems PATCH, got ${patchPoi.status}`);

        const patchCii = await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/CustomerInvoiceItems(${ciiId})`, {
            amount: 99999
        }, adminH);
        assert.strictEqual(patchCii.status, 403, `Expected 403 on locked CustomerInvoiceItems PATCH, got ${patchCii.status}`);

        const delCii = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoiceItems(${ciiId})`, undefined, adminH);
        assert.strictEqual(delCii.status, 403, `Expected 403 on locked CustomerInvoiceItems DELETE, got ${delCii.status}`);
    });
});
