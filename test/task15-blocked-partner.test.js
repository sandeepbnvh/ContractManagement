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

describe('Task 15: Block new contracts, POs, and invoices for blocked/inactive partners', () => {
    let server, baseUrl, adminToken, blockedBpId, inactiveBpId, activeCcId, projId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        blockedBpId = cds.utils.uuid();
        inactiveBpId = cds.utils.uuid();
        projId = cds.utils.uuid();
        activeCcId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: blockedBpId, bpNumber: 'BP1501', name: 'Blocked Co', roleType_code: 'CUSTOMER', status_code: 'BLOCKED' },
            { ID: inactiveBpId, bpNumber: 'BP1502', name: 'Inactive Co', roleType_code: 'VENDOR', status_code: 'INACTIVE' }
        ]);
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ1501', name: 'BP Guard Proj', customer_ID: blockedBpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: activeCcId, contractNumber: 'CC1501', description: 'Pre-existing', customer_ID: blockedBpId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't15_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't15_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('blocks new CustomerContract for BLOCKED customer (400)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/CustomerContracts', {
            description: 'Should fail', customer_ID: blockedBpId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 5000, currency_code: 'USD', IsActiveEntity: true
        }, adminToken);
        assert.strictEqual(res.status, 400);
    });

    it('blocks new VendorContract for INACTIVE vendor (400)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/VendorContracts', {
            description: 'Should fail', vendor_ID: inactiveBpId,
            startDate: '2026-01-01', endDate: '2026-12-31', valueLimit: 5000, currency_code: 'USD', IsActiveEntity: true
        }, adminToken);
        assert.strictEqual(res.status, 400);
    });

    it('blocks new CustomerInvoice for BLOCKED customer (400)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: blockedBpId, project_ID: projId, customerContract_ID: activeCcId,
            totalAmount: 500, currency_code: 'USD', dueDate: '2026-06-01', IsActiveEntity: true
        }, adminToken);
        assert.strictEqual(res.status, 400);
        assert.match(res.data?.error?.message || '', /BLOCKED|INACTIVE/i);
    });
});
