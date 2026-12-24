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

describe('Pilot Task 5: Limits, concurrent saves, partial payments, cancellation release, mixed currencies', () => {
    let server, baseUrl, adminToken, bpId, projId, ccId, ccItemId, poId, poItemId, consId;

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
        poId = cds.utils.uuid();
        poItemId = cds.utils.uuid();
        consId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP0501', name: 'Money Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP0501', firstName: 'Mo', lastName: 'Ney', fullName: 'EMP0501 - Mo Ney',
            email: 'mo@p.com', billingType: 'HOURLY', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ0501', name: 'Money Proj', customer_ID: bpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries([
            { ID: ccId, contractNumber: 'CC0501', description: 'USD Cap', customer_ID: bpId, project_ID: projId, startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE' },
            { ID: cds.utils.uuid(), contractNumber: 'CC0502', description: 'INR Cap', customer_ID: bpId, project_ID: projId, startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 500000, currency_code: 'INR', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.CustomerContractItems).entries({
            ID: ccItemId, itemNumber: '10', description: 'Item', billingModel: 'TIME_MATERIAL',
            targetValue: 10000, currency_code: 'USD', contract_ID: ccId
        });
        await INSERT.into(db.CustomerPOs).entries({
            ID: poId, poNumber: 'CPO0501', date: '2026-01-15', customerContract_ID: ccId, status_code: 'APPROVED'
        });
        await INSERT.into(db.CustomerPOItems).entries({
            ID: poItemId, itemNumber: '10', allocatedAmount: 2000, currency_code: 'USD', contractItem_ID: ccItemId, po_ID: poId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'p5_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@p.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'p5_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('rejects invoice exceeding PO item allocation even when contract cap has headroom', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, project_ID: projId, customerContract_ID: ccId, customerPO_ID: poId,
            totalAmount: 2500, currency_code: 'USD', dueDate: '2026-06-01', IsActiveEntity: true,
            items: [{
                itemNumber: '10', description: 'Over PO', quantity: 25, rate: 100, amount: 2500,
                project_ID: projId, customerContractItem_ID: ccItemId, customerPOItem_ID: poItemId
            }]
        }, adminToken);
        assert.strictEqual(res.status, 400);
        assert.match(JSON.stringify(res.data?.error || {}), /PO Item allocation/i);
    });

    it('serializes concurrent PO item additions so total never exceeds contract limit', async () => {
        // Existing PO item is 2000; contract cap is 10000 -> remaining 8000.
        // Fire two concurrent 6000 additions; at most ONE may succeed.
        await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=true)/ContractingService.draftEdit`, {}, adminToken);
        const [r1, r2] = await Promise.all([
            reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerPOs(ID=${poId},IsActiveEntity=false)/items`, {
                itemNumber: '20', allocatedAmount: 6000, currency_code: 'USD', contractItem_ID: ccItemId
            }, adminToken),
            reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerPOs(ID=${poId},IsActiveEntity=false)/items`, {
                itemNumber: '30', allocatedAmount: 6000, currency_code: 'USD', contractItem_ID: ccItemId
            }, adminToken)
        ]);
        const successes = [r1, r2].filter(r => r.status >= 200 && r.status < 300).length;
        await reqJson(baseUrl, 'DELETE', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=false)`, undefined, adminToken);
        assert.ok(successes <= 1, `Concurrent PO additions must not both succeed beyond cap (succeeded: ${successes})`);
    });

    it('handles partial payments, rejects overpayment, and cancels cleanly releasing timesheets', async () => {
        const db = cds.entities('contractmanagement');
        const inv1 = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, project_ID: projId, customerContract_ID: ccId,
            totalAmount: 1000, currency_code: 'USD', dueDate: '2026-07-01', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'Pay test', quantity: 10, rate: 100, amount: 1000, project_ID: projId, customerContractItem_ID: ccItemId }]
        }, adminToken);
        assert.strictEqual(inv1.status, 201);
        const id1 = inv1.data.ID;

        await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${id1},IsActiveEntity=true)/BillingService.sendInvoice`, {}, adminToken);

        const over = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${id1},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 1100 }, adminToken);
        assert.strictEqual(over.status, 400);

        const p1 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${id1},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 400 }, adminToken);
        assert.strictEqual(p1.data.status_code, 'PARTIALLY_PAID');
        const p2 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${id1},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 600 }, adminToken);
        assert.strictEqual(p2.data.status_code, 'PAID');

        // Cancellation releases timesheet
        const tsId = cds.utils.uuid();
        const inv2 = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, project_ID: projId, customerContract_ID: ccId,
            totalAmount: 500, currency_code: 'USD', dueDate: '2026-08-01', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'TS bill', quantity: 5, rate: 100, amount: 500, project_ID: projId, customerContractItem_ID: ccItemId }]
        }, adminToken);
        await INSERT.into(db.Timesheets).entries({
            ID: tsId, consultant_ID: consId, project_ID: projId, workDate: '2026-03-01', hours: 5,
            status_code: 'APPROVED', customerInvoice_ID: inv2.data.ID
        });
        const cancelled = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${inv2.data.ID},IsActiveEntity=true)/BillingService.cancel`, { reason: 'Reissue' }, adminToken);
        assert.strictEqual(cancelled.data.status_code, 'CANCELLED');
        const ts = await SELECT.one.from(db.Timesheets).where({ ID: tsId });
        assert.strictEqual(ts.customerInvoice_ID, null);
    });

    it('keeps USD and INR separated in AI assistant currency summary', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/analytics/askAssistant', {
            prompt: 'Total customer contract value'
        }, adminToken);
        assert.strictEqual(res.status, 200);
        const text = `${res.data.answer || ''} ${JSON.stringify(res.data.highlights || [])}`;
        assert.ok(!text.includes('510000') && !text.includes('510,000'), 'Must NEVER sum USD 10,000 + INR 500,000 together');
    });
});
