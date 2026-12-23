const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

async function reqJson(baseUrl, method, urlPath, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('Task 16: Invoice limits count saved DRAFT invoices, exclude only CANCELLED', () => {
    let server, baseUrl, adminToken, bpId, projId, ccId, ccItemId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        bpId = cds.utils.uuid();
        projId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        ccItemId = cds.utils.uuid();
        const savedDraftId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP1601', name: 'Limit Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ1601', name: 'Limit Proj', customer_ID: bpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC1601', description: 'Cap Test', customer_ID: bpId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: ccItemId, itemNumber: '10', description: 'Cap Item', billingModel: 'TIME_MATERIAL',
            targetValue: 10000, currency_code: 'USD', contract_ID: ccId
        });
        // Saved unsent DRAFT invoice of 7000
        await INSERT.into(db.CustomerInvoices).entries({
            ID: savedDraftId, invoiceNumber: 'CINV1601', customer_ID: bpId, project_ID: projId,
            customerContract_ID: ccId, totalAmount: 7000, currency_code: 'USD', dueDate: '2026-06-01', status_code: 'DRAFT'
        });
        await INSERT.into(db.CustomerInvoiceItems).entries({
            ID: cds.utils.uuid(), itemNumber: '10', description: 'Saved draft line', quantity: 70, rate: 100, amount: 7000,
            project_ID: projId, customerContractItem_ID: ccItemId, invoice_ID: savedDraftId
        });
        // CANCELLED invoice of 9000 (must NOT count against limit)
        const cancelledId = cds.utils.uuid();
        await INSERT.into(db.CustomerInvoices).entries({
            ID: cancelledId, invoiceNumber: 'CINV1602', customer_ID: bpId, project_ID: projId,
            customerContract_ID: ccId, totalAmount: 9000, currency_code: 'USD', dueDate: '2026-06-01', status_code: 'CANCELLED'
        });
        await INSERT.into(db.CustomerInvoiceItems).entries({
            ID: cds.utils.uuid(), itemNumber: '10', description: 'Cancelled line', quantity: 90, rate: 100, amount: 9000,
            project_ID: projId, customerContractItem_ID: ccItemId, invoice_ID: cancelledId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't16_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't16_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('rejects a new invoice of 4000 when a saved DRAFT of 7000 already exists (cap 10000)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, project_ID: projId, customerContract_ID: ccId,
            totalAmount: 4000, currency_code: 'USD', dueDate: '2026-07-01', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'New line', quantity: 40, rate: 100, amount: 4000, project_ID: projId, customerContractItem_ID: ccItemId }]
        }, adminToken);
        assert.strictEqual(res.status, 400, `Expected 400 because DRAFT (7000) + 4000 > 10000, got ${res.status}`);
    });

    it('allows a new invoice of 3000 (DRAFT 7000 + 3000 = 10000, CANCELLED 9000 ignored)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, project_ID: projId, customerContract_ID: ccId,
            totalAmount: 3000, currency_code: 'USD', dueDate: '2026-07-01', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'Exact fit', quantity: 30, rate: 100, amount: 3000, project_ID: projId, customerContractItem_ID: ccItemId }]
        }, adminToken);
        assert.strictEqual(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.data)}`);
    });
});
