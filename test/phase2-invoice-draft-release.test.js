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
    let ccId;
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

        const bpId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        const projId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        tsId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({ ID: bpId, bpNumber: 'CUST0001', name: 'Acme', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' });
        await INSERT.into(db.Consultants).entries({ ID: consId, employeeId: 'EMP0001', firstName: 'Jane', lastName: 'Doe', fullName: 'EMP0001 - Jane Doe', email: 'j@t.com', status_code: 'ACTIVE', billingType: 'HOURLY' });
        await INSERT.into(db.Projects).entries({ ID: projId, projectCode: 'PRJ20260001', name: 'Alpha', customer_ID: bpId, status_code: 'ACTIVE' });
        await INSERT.into(db.ProjectAssignments).entries({ ID: cds.utils.uuid(), project_ID: projId, consultant_ID: consId, customSellRate: 100, currency_code: 'USD' });
        await INSERT.into(db.CustomerContracts).entries({ ID: ccId, contractNumber: 'CC20260001', customer_ID: bpId, project_ID: projId, totalValue: 50000, currency_code: 'USD', status_code: 'ACTIVE' });
        await INSERT.into(db.CustomerContractItems).entries({ ID: cds.utils.uuid(), contract_ID: ccId, itemNumber: '10', targetValue: 50000, currency_code: 'USD' });
        await INSERT.into(db.Timesheets).entries({ ID: tsId, consultant_ID: consId, project_ID: projId, date: '2026-06-01', hoursWorked: 8, taskDetails: 'Work', status_code: 'APPROVED' });
    });

    after(() => { if (server) server.close(); });

    it('releases timesheets when a draft CustomerInvoice is discarded', async () => {
        const draft = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', { status_code: 'DRAFT' }, adminHeaders);
        assert.strictEqual(draft.status, 201);
        const draftId = draft.data.ID;

        const patch = await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)`, { customerContract_ID: ccId }, adminHeaders);
        assert.strictEqual(patch.status, 200);

        const tsLinked = await SELECT.one.from(db.Timesheets).where({ ID: tsId });
        assert.ok(tsLinked.customerInvoiceItem_ID, 'Expected draft PATCH to link timesheet');

        // Discard draft
        const del = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)`, undefined, adminHeaders);
        assert.ok([200, 204].includes(del.status));

        const ts = await SELECT.one.from(db.Timesheets).where({ ID: tsId });
        assert.strictEqual(ts.customerInvoiceItem_ID, null, 'Timesheet must be released when draft invoice is discarded');
        assert.strictEqual(ts.customerInvoice_ID, null, 'Timesheet helper invoice link must be cleared');
    });

    it('releases timesheets when contract is cleared on a draft CustomerInvoice', async () => {
        const draft = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', { status_code: 'DRAFT' }, adminHeaders);
        const draftId = draft.data.ID;

        await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)`, { customerContract_ID: ccId }, adminHeaders);
        const tsLinked = await SELECT.one.from(db.Timesheets).where({ ID: tsId });
        assert.ok(tsLinked.customerInvoiceItem_ID);

        await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)`, { customerContract_ID: null }, adminHeaders);
        const tsReleased = await SELECT.one.from(db.Timesheets).where({ ID: tsId });
        assert.strictEqual(tsReleased.customerInvoiceItem_ID, null);
        assert.strictEqual(tsReleased.customerInvoice_ID, null);

        await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)`, undefined, adminHeaders);
    });

    it('releases timesheets when a draft CustomerInvoiceItem is deleted', async () => {
        const draft = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', { status_code: 'DRAFT' }, adminHeaders);
        assert.strictEqual(draft.status, 201);
        const draftId = draft.data.ID;

        await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)`, { customerContract_ID: ccId }, adminHeaders);

        const itemsRes = await reqJson(baseUrl, 'GET', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)/items`, undefined, adminHeaders);
        assert.strictEqual(itemsRes.data.value.length, 1);
        const itemId = itemsRes.data.value[0].ID;

        const delItem = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoiceItems(ID=${itemId},IsActiveEntity=false)`, undefined, adminHeaders);
        assert.ok([200, 204].includes(delItem.status));

        const ts = await SELECT.one.from(db.Timesheets).where({ ID: tsId });
        assert.strictEqual(ts.customerInvoiceItem_ID, null, 'Timesheet must be released when its draft invoice item is deleted');
        assert.strictEqual(ts.customerInvoice_ID, null);

        // Clean up draft
        await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoices(ID=${draftId},IsActiveEntity=false)`, undefined, adminHeaders);
    });
});
