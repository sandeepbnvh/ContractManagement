const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
process.env.APP_URL = 'https://pilot.example.com';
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

describe('Pilot Task 14: Full End-to-End Pilot Flow', () => {
    let server, baseUrl;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        const customServer = require('../srv/server');
        // Never send real SMTP mail during automated tests
        delete process.env.SMTP_HOST;
        delete process.env.SMTP_USER;
        delete process.env.SMTP_PASS;
        server = await customServer({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(() => { if (server) server.close(); });

    it('runs invite -> set password -> login -> contract -> PO -> timesheet -> invoice -> payment -> outsider refused', async () => {
        const db = cds.entities('contractmanagement');
        const bpId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        const projId = cds.utils.uuid();
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'e2e_admin', password: hashPassword('StrongAdmin!2026'),
            email: 'admin@e2e.com', userType_code: 'ADMIN', isApproved: true
        });
        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP-E2E', name: 'Pilot Customer', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'cust@e2e.com'
        });
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-E2E', firstName: 'Sam', lastName: 'Pilot', fullName: 'EMP-E2E - Sam Pilot',
            email: 'sam@e2e.com', billingType: 'HOURLY', status_code: 'ACTIVE', sellRate: 100
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ-E2E', name: 'Pilot Project', customer_ID: bpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.ProjectAssignments).entries({
            ID: cds.utils.uuid(), consultant_ID: consId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31', customSellRate: 120, currency_code: 'USD'
        });

        // 1. Admin logs in & invites consultant
        const adminLogin = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'e2e_admin', password: 'StrongAdmin!2026' });
        assert.strictEqual(adminLogin.status, 200);
        const adminToken = adminLogin.data.token;

        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', { entityType: 'CONSULTANT', recordId: consId }, adminToken);
        assert.strictEqual(inv.status, 200);
        const rawToken = new URL(inv.data.inviteLink.replace('/#/', '/')).searchParams.get('token');

        // 2. Consultant sets password & logs in
        const accept = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', { token: rawToken, newPassword: 'SamStrongPassword!1' });
        assert.strictEqual(accept.status, 200);
        const consLogin = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: inv.data.username, password: 'SamStrongPassword!1' });
        assert.strictEqual(consLogin.status, 200);
        const consToken = consLogin.data.token;

        // 3. Outsider / unauthenticated & wrong-role refusals
        const noAuth = await reqJson(baseUrl, 'GET', '/odata/v4/contracts/CustomerContracts');
        assert.strictEqual(noAuth.status, 401);
        const consBlockedContracts = await reqJson(baseUrl, 'GET', '/odata/v4/contracts/CustomerContracts', undefined, consToken);
        assert.strictEqual(consBlockedContracts.status, 403);
        const consBlockedInvite = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', { entityType: 'PARTNER', recordId: bpId }, consToken);
        assert.strictEqual(consBlockedInvite.status, 403);

        // 4. Admin creates & activates Customer Contract
        const cc = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/CustomerContracts', {
            description: 'Pilot Agreement', customer_ID: bpId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 50000, currency_code: 'USD', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'Consulting', billingModel: 'TIME_MATERIAL', targetValue: 50000, currency_code: 'USD' }]
        }, adminToken);
        assert.strictEqual(cc.status, 201);
        const ccId = cc.data.ID;
        const ccItems = await SELECT.from(db.CustomerContractItems).where({ contract_ID: ccId });
        const ccItemId = ccItems[0].ID;

        assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=true)/ContractingService.submit`, {}, adminToken)).data.status_code, 'SUBMITTED');
        assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=true)/ContractingService.approve`, {}, adminToken)).data.status_code, 'APPROVED');
        assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=true)/ContractingService.activate`, {}, adminToken)).data.status_code, 'ACTIVE');

        // 5. Create & approve PO
        const poId = cds.utils.uuid();
        await INSERT.into(db.CustomerPOs).entries({ ID: poId, poNumber: 'CPO-E2E-1', date: '2026-01-15', customerContract_ID: ccId, status_code: 'DRAFT' });
        assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerPOs(ID=${poId},IsActiveEntity=true)/ContractingService.approve`, {}, adminToken)).data.status_code, 'APPROVED');

        // 6. Timesheet entry recorded
        const tsId = cds.utils.uuid();
        await INSERT.into(db.Timesheets).entries({
            ID: tsId, consultant_ID: consId, project_ID: projId, workDate: '2026-02-01', hours: 10, status_code: 'APPROVED'
        });

        // 7. Create Customer Invoice, send, partial + full pay
        const invoice = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: bpId, project_ID: projId, customerContract_ID: ccId, customerPO_ID: poId,
            totalAmount: 1200, currency_code: 'USD', dueDate: '2026-06-01', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: '10h Consulting', quantity: 10, rate: 120, amount: 1200, project_ID: projId, customerContractItem_ID: ccItemId }]
        }, adminToken);
        assert.strictEqual(invoice.status, 201);
        const invId = invoice.data.ID;

        assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${invId},IsActiveEntity=true)/BillingService.sendInvoice`, {}, adminToken)).data.status_code, 'SENT');
        const p1 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${invId},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 500, reason: 'Part 1' }, adminToken);
        assert.strictEqual(p1.data.status_code, 'PARTIALLY_PAID');
        const p2 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(ID=${invId},IsActiveEntity=true)/BillingService.recordPayment`, { amount: 700, reason: 'Final' }, adminToken);
        assert.strictEqual(p2.data.status_code, 'PAID');
    });
});
