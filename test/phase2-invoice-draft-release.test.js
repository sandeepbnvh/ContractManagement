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

describe('Phase 2.1: Draft CustomerInvoice timesheet release', () => {
    let server;
    let baseUrl;
    let adminHeaders;
    let db;
    let bpId;
    let ccId;
    let ccItemId;
    let tsId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        db = cds.entities('contractmanagement');

        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'p2_admin', password: hashPassword('StrongAdmin!2026'),
            email: 'p2@t.com', userType_code: 'ADMIN', isApproved: true
        });
        const login = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'p2_admin', password: 'StrongAdmin!2026' });
        adminHeaders = { Authorization: `Bearer ${login.data.token}` };

        bpId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        const projId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        tsId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({ ID: bpId, bpNumber: 'CUST0001', name: 'Acme', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' });
        await INSERT.into(db.Consultants).entries({ ID: consId, employeeId: 'EMP0001', firstName: 'Jane', lastName: 'Doe', fullName: 'EMP0001 - Jane Doe', email: 'j@t.com', status_code: 'ACTIVE', billingType: 'HOURLY' });
        await INSERT.into(db.Projects).entries({ ID: projId, projectCode: 'PRJ20260001', name: 'Alpha', customer_ID: bpId, status_code: 'ACTIVE' });
        await INSERT.into(db.ProjectAssignments).entries({ ID: cds.utils.uuid(), project_ID: projId, consultant_ID: consId, customSellRate: 100, currency_code: 'USD' });
        await INSERT.into(db.CustomerContracts).entries({ ID: ccId, contractNumber: 'CC20260001', customer_ID: bpId, project_ID: projId, totalValue: 50000, currency_code: 'USD', status_code: 'ACTIVE' });
        ccItemId = cds.utils.uuid();
        await INSERT.into(db.CustomerContractItems).entries({ ID: ccItemId, contract_ID: ccId, itemNumber: '10', targetValue: 50000, currency_code: 'USD' });
        await INSERT.into(db.Timesheets).entries({ ID: tsId, consultant_ID: consId, project_ID: projId, date: '2026-06-01', hoursWorked: 8, taskDetails: 'Work', status_code: 'APPROVED' });
    });

    after(() => { if (server) server.close(); });

    it('disables OData draft editing on CustomerInvoices (draftEdit returns 404)', async () => {
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, customerContract_ID: ccId, totalAmount: 800, currency_code: 'USD', dueDate: '2026-07-01', status_code: 'DRAFT',
            items: [{ itemNumber: '10', description: 'Work', quantity: 8, rate: 100, amount: 800, customerContractItem_ID: ccItemId }]
        }, adminHeaders);
        assert.strictEqual(inv.status, 201);
        const invId = inv.data.ID;

        const edit = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${invId})/BillingService.draftEdit`, {}, adminHeaders);
        assert.strictEqual(edit.status, 404, 'draftEdit must not exist once drafts are removed');

        const del = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoices(${invId})`, undefined, adminHeaders);
        assert.ok([200, 204].includes(del.status));
    });

    it('keeps timesheets unlinked when cancelling a DRAFT CustomerInvoice', async () => {
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, customerContract_ID: ccId, totalAmount: 800, currency_code: 'USD', dueDate: '2026-07-01', status_code: 'DRAFT',
            items: [{ itemNumber: '10', description: 'Work', quantity: 8, rate: 100, amount: 800, customerContractItem_ID: ccItemId }]
        }, adminHeaders);
        assert.strictEqual(inv.status, 201);
        const invId = inv.data.ID;

        await UPDATE(db.Timesheets).set({ customerInvoice_ID: invId }).where({ ID: tsId });

        const cancel = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${invId})/BillingService.cancel`, { reason: 'Release' }, adminHeaders);
        assert.strictEqual(cancel.status, 200);

        const ts = await SELECT.one.from(db.Timesheets).where({ ID: tsId });
        assert.strictEqual(ts.customerInvoiceItem_ID, null);
        assert.strictEqual(ts.customerInvoice_ID, null);
    });
});
