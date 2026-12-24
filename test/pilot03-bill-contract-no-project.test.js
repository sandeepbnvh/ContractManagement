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
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('Pilot Task 3: CustomerContracts without a project are billable end-to-end', () => {
    let server, baseUrl, adminToken, bpId, ccId, ccItemId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        bpId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        ccItemId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP0301', name: 'NoProj Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC0301', description: 'Frame Agreement', customer_ID: bpId, project_ID: null,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 25000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: ccItemId, itemNumber: '10', description: 'Retainer', billingModel: 'FIXED_PRICE',
            targetValue: 25000, currency_code: 'USD', contract_ID: ccId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'p3_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@p.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'p3_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('creates, sends, and pays a CustomerInvoice for a contract with no project', async () => {
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId,
            customerContract_ID: ccId,
            totalAmount: 5000,
            currency_code: 'USD',
            dueDate: '2026-06-30',
            IsActiveEntity: true,
            items: [{
                itemNumber: '10',
                description: 'Monthly retainer',
                quantity: 1,
                rate: 5000,
                amount: 5000,
                customerContractItem_ID: ccItemId
            }]
        }, adminToken);
        assert.strictEqual(inv.status, 201, `Expected 201, got ${inv.status}: ${JSON.stringify(inv.data)}`);

        const sent = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${inv.data.ID},IsActiveEntity=true)/BillingService.sendInvoice`, { reason: 'Issued' }, adminToken);
        assert.strictEqual(sent.status, 200);
        assert.strictEqual(sent.data.status_code, 'SENT');

        const paid = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${inv.data.ID},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 5000, reason: 'Paid in full' }, adminToken);
        assert.strictEqual(paid.status, 200);
        assert.strictEqual(paid.data.status_code, 'PAID');
    });
});
