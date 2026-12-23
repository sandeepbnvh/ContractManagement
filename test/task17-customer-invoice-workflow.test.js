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

describe('Task 17: Customer invoice send, cancel (release timesheets), partial/full payment, auto-overdue', () => {
    let server, baseUrl, adminToken, bpId, projId, ccId, invId, invCancelId, tsId;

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
        const consId = cds.utils.uuid();
        invId = cds.utils.uuid();
        invCancelId = cds.utils.uuid();
        tsId = cds.utils.uuid();
        const invItemId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP1701', name: 'Pay Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP1701', firstName: 'Gina', lastName: 'Bill', fullName: 'EMP1701 - Gina Bill',
            email: 'g@t.com', billingType: 'HOURLY', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ1701', name: 'Pay Proj', customer_ID: bpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC1701', description: 'Pay', customer_ID: bpId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 50000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        const ccItemId = cds.utils.uuid();
        await INSERT.into(db.CustomerContractItems).entries({
            ID: ccItemId, itemNumber: '10', description: 'Work', billingModel: 'TIME_MATERIAL',
            targetValue: 50000, currency_code: 'USD', contract_ID: ccId
        });
        await INSERT.into(db.CustomerInvoices).entries([
            { ID: invId, invoiceNumber: 'CINV1701', customer_ID: bpId, project_ID: projId, customerContract_ID: ccId, totalAmount: 1000, currency_code: 'USD', dueDate: '2025-01-01', status_code: 'DRAFT' },
            { ID: invCancelId, invoiceNumber: 'CINV1702', customer_ID: bpId, project_ID: projId, customerContract_ID: ccId, totalAmount: 800, currency_code: 'USD', dueDate: '2026-12-01', status_code: 'DRAFT' }
        ]);
        await INSERT.into(db.CustomerInvoiceItems).entries({
            ID: invItemId, itemNumber: '10', description: 'TS line', quantity: 8, rate: 100, amount: 800,
            project_ID: projId, customerContractItem_ID: ccItemId, invoice_ID: invCancelId
        });
        await INSERT.into(db.Timesheets).entries({
            ID: tsId, consultant_ID: consId, project_ID: projId, workDate: '2026-02-01', hours: 8,
            status_code: 'APPROVED', customerInvoiceItem_ID: invItemId, customerInvoice_ID: invCancelId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't17_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't17_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('sends invoice, marks overdue past dueDate, records partial and full payment', async () => {
        const sent = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${invId},IsActiveEntity=true)/BillingService.sendInvoice`, { reason: 'Issued' }, adminToken);
        assert.strictEqual(sent.status, 200);
        assert.strictEqual(sent.data.status_code, 'SENT');

        const overdue = await reqJson(baseUrl, 'POST', '/odata/v4/billing/markOverdueInvoices', {}, adminToken);
        assert.strictEqual(overdue.status, 200);
        assert.ok(overdue.data.overdueCount >= 1);

        const part = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${invId},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 400, reason: 'Wire 1' }, adminToken);
        assert.strictEqual(part.status, 200);
        assert.strictEqual(part.data.status_code, 'PARTIALLY_PAID');
        assert.strictEqual(Number(part.data.paidAmount), 400);

        const full = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${invId},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 600, reason: 'Wire 2' }, adminToken);
        assert.strictEqual(full.status, 200);
        assert.strictEqual(full.data.status_code, 'PAID');
        assert.strictEqual(Number(full.data.paidAmount), 1000);
    });

    it('cancelling a customer invoice releases linked timesheets', async () => {
        const can = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${invCancelId},IsActiveEntity=true)/BillingService.cancel`, { reason: 'Billing error' }, adminToken);
        assert.strictEqual(can.status, 200);
        assert.strictEqual(can.data.status_code, 'CANCELLED');

        const { Timesheets } = cds.entities('contractmanagement');
        const ts = await SELECT.one.from(Timesheets).where({ ID: tsId });
        assert.strictEqual(ts.customerInvoiceItem_ID, null, 'Timesheet must be released on invoice cancel');
        assert.strictEqual(ts.customerInvoice_ID, null, 'Timesheet helper invoice ref must be cleared');
    });
});
