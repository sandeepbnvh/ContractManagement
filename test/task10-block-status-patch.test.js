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

describe('Task 10: Block direct status_code PATCH (active & drafts) and record StatusHistory', () => {
    let server, baseUrl, adminToken;
    let ccId, projId, invId, bpId;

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
        invId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP1001', name: 'Status Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ1001', name: 'Status Proj', customer_ID: bpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'PLANNING'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC1001', description: 'Test', customer_ID: bpId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 50000, currency_code: 'USD', status_code: 'DRAFT'
        });
        await INSERT.into(db.CustomerInvoices).entries({
            ID: invId, invoiceNumber: 'CINV1001', customer_ID: bpId, project_ID: projId, customerContract_ID: ccId,
            totalAmount: 1000, currency_code: 'USD', dueDate: '2026-06-01', status_code: 'DRAFT'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't10_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't10_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('blocks direct PATCH of status_code on active CustomerContracts (403)', async () => {
        const res = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=true)`, {
            status_code: 'ACTIVE'
        }, adminToken);
        assert.strictEqual(res.status, 403);
    });

    it('blocks direct PATCH of status_code on draft CustomerContracts (403)', async () => {
        const edit = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=true)/ContractingService.draftEdit`, {}, adminToken);
        assert.strictEqual(edit.status, 201);
        const res = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=false)`, {
            status_code: 'ACTIVE'
        }, adminToken);
        assert.strictEqual(res.status, 403);
        await reqJson(baseUrl, 'DELETE', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=false)`, undefined, adminToken);
    });

    it('blocks direct PATCH of status_code on active Projects (403)', async () => {
        const res = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/Projects(ID=${projId},IsActiveEntity=true)`, {
            status_code: 'ACTIVE'
        }, adminToken);
        assert.strictEqual(res.status, 403);
    });

    it('blocks direct PATCH of status_code on active CustomerInvoices (403)', async () => {
        const res = await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/CustomerInvoices(ID=${invId},IsActiveEntity=true)`, {
            status_code: 'PAID'
        }, adminToken);
        assert.strictEqual(res.status, 403);
    });
});
