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

describe('Pilot Task 4: Block DELETE on non-DRAFT contracts or contracts with POs/invoices/payments', () => {
    let server, baseUrl, adminToken, ccSubmittedId, ccWithPoId, ccWithInvId, ccEmptyDraftId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        const bpId = cds.utils.uuid();
        ccSubmittedId = cds.utils.uuid();
        ccWithPoId = cds.utils.uuid();
        ccWithInvId = cds.utils.uuid();
        ccEmptyDraftId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP0401', name: 'Del Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries([
            { ID: ccSubmittedId, contractNumber: 'CC0401', description: 'Sub', customer_ID: bpId, startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 1000, currency_code: 'USD', status_code: 'SUBMITTED' },
            { ID: ccWithPoId,    contractNumber: 'CC0402', description: 'PO',  customer_ID: bpId, startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 1000, currency_code: 'USD', status_code: 'DRAFT' },
            { ID: ccWithInvId,   contractNumber: 'CC0403', description: 'Inv', customer_ID: bpId, startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 1000, currency_code: 'USD', status_code: 'DRAFT' },
            { ID: ccEmptyDraftId, contractNumber: 'CC0404', description: 'Ok', customer_ID: bpId, startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 1000, currency_code: 'USD', status_code: 'DRAFT' }
        ]);
        await INSERT.into(db.CustomerPOs).entries({
            ID: cds.utils.uuid(), poNumber: 'CPO0401', date: '2026-02-01', customerContract_ID: ccWithPoId, status_code: 'DRAFT'
        });
        await INSERT.into(db.CustomerInvoices).entries({
            ID: cds.utils.uuid(), invoiceNumber: 'CINV0401', customer_ID: bpId, customerContract_ID: ccWithInvId,
            totalAmount: 500, currency_code: 'USD', dueDate: '2026-06-01', status_code: 'DRAFT'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'p4_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@p.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'p4_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('blocks deleting a SUBMITTED contract (409)', async () => {
        const res = await reqJson(baseUrl, 'DELETE', `/odata/v4/contracts/CustomerContracts(ID=${ccSubmittedId},IsActiveEntity=true)`, undefined, adminToken);
        assert.strictEqual(res.status, 409);
    });

    it('blocks deleting a DRAFT contract that has POs (409)', async () => {
        const res = await reqJson(baseUrl, 'DELETE', `/odata/v4/contracts/CustomerContracts(ID=${ccWithPoId},IsActiveEntity=true)`, undefined, adminToken);
        assert.strictEqual(res.status, 409);
    });

    it('blocks deleting a DRAFT contract that has invoices (409)', async () => {
        const res = await reqJson(baseUrl, 'DELETE', `/odata/v4/contracts/CustomerContracts(ID=${ccWithInvId},IsActiveEntity=true)`, undefined, adminToken);
        assert.strictEqual(res.status, 409);
    });

    it('allows deleting an empty DRAFT contract with no POs or invoices (204)', async () => {
        const res = await reqJson(baseUrl, 'DELETE', `/odata/v4/contracts/CustomerContracts(ID=${ccEmptyDraftId},IsActiveEntity=true)`, undefined, adminToken);
        assert.strictEqual(res.status, 204);
    });
});
