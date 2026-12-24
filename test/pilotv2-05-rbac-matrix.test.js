'use strict';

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

describe('PilotV2 Task 5: RBAC matrix & financial records cannot be deleted', () => {
    let server, baseUrl, adminToken, consToken, partnerToken;
    let invSentId, vinvAppId, ccId, bpId, projId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');

        bpId = cds.utils.uuid();
        const vendBpId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        projId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        const vcId = cds.utils.uuid();
        invSentId = cds.utils.uuid();
        vinvAppId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: bpId, bpNumber: 'CUST905', name: 'Cust 5', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' },
            { ID: vendBpId, bpNumber: 'VEND905', name: 'Vend 5', roleType_code: 'VENDOR', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Consultants).entries({ ID: consId, employeeId: 'EMP905', firstName: 'C', lastName: '5', fullName: 'C 5', email: 'c@t5.com', billingType: 'HOURLY', status_code: 'ACTIVE' });
        await INSERT.into(db.Projects).entries({ ID: projId, projectCode: 'PRJ905', name: 'P5', customer_ID: bpId, startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE' });
        await INSERT.into(db.CustomerContracts).entries({ ID: ccId, contractNumber: 'CC905', customer_ID: bpId, project_ID: projId, startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 50000, currency_code: 'INR', status_code: 'ACTIVE' });
        await INSERT.into(db.VendorContracts).entries({ ID: vcId, contractNumber: 'VC905', vendor_ID: vendBpId, project_ID: projId, startDate: '2026-01-01', endDate: '2026-12-31', maxVendorValue: 20000, currency_code: 'INR', status_code: 'ACTIVE' });
        await INSERT.into(db.CustomerInvoices).entries({ ID: invSentId, invoiceNumber: 'CINV905', customer_ID: bpId, project_ID: projId, customerContract_ID: ccId, totalAmount: 1000, currency_code: 'INR', dueDate: '2026-06-01', status_code: 'SENT' });
        await INSERT.into(db.VendorInvoices).entries({ ID: vinvAppId, invoiceNumber: 'VINV905', vendorInvoiceRef: 'VREF905', vendor_ID: vendBpId, vendorContract_ID: vcId, totalAmount: 500, currency_code: 'INR', dueDate: '2026-06-01', status_code: 'APPROVED' });

        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 't5_admin', password: hashPassword('StrongPass!2026'), email: 'a@t5.com', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 't5_cons', password: hashPassword('StrongPass!2026'), email: 'c@t5.com', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: cds.utils.uuid(), username: 't5_part', password: hashPassword('StrongPass!2026'), email: 'p@t5.com', userType_code: 'PARTNER', businessPartner_ID: bpId, isApproved: true }
        ]);
        const login = async (u) => (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: u, password: 'StrongPass!2026' })).data.token;
        adminToken = await login('t5_admin');
        consToken = await login('t5_cons');
        partnerToken = await login('t5_part');
    });

    after(() => { if (server) server.close(); });

    it('denies anonymous access to protected services (401)', async () => {
        for (const url of [
            '/odata/v4/master-data/BusinessPartners',
            '/odata/v4/master-data/Consultants',
            '/odata/v4/contracts/CustomerContracts',
            '/odata/v4/billing/CustomerInvoices',
            '/odata/v4/analytics/AuditLogs'
        ]) {
            const res = await reqJson(baseUrl, 'GET', url);
            assert.strictEqual(res.status, 401, `Expected 401 for anonymous on ${url}, got ${res.status}`);
        }
    });

    it('enforces role denials for Consultant and Partner across entities and Admin actions', async () => {
        // Consultant cannot read contracts, invoices, audit logs, or BPs
        for (const url of [
            '/odata/v4/contracts/CustomerContracts',
            '/odata/v4/billing/CustomerInvoices',
            '/odata/v4/analytics/AuditLogs',
            '/odata/v4/master-data/BusinessPartners'
        ]) {
            const res = await reqJson(baseUrl, 'GET', url, undefined, consToken);
            assert.strictEqual(res.status, 403, `Expected 403 for Consultant on ${url}, got ${res.status}`);
        }
        // Consultant & Partner cannot run Admin actions
        for (const tok of [consToken, partnerToken]) {
            assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/master-data/Projects(${projId})/MasterDataService.start`, {}, tok)).status, 403);
            assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.terminate`, { reason: 'x' }, tok)).status, 403);
            assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${invSentId})/BillingService.cancel`, { reason: 'x' }, tok)).status, 403);
            assert.strictEqual((await reqJson(baseUrl, 'POST', `/odata/v4/auth/inviteUser`, { entityType: 'CONSULTANT', recordId: cds.utils.uuid(), email: 'x@y.com' }, tok)).status, 403);
        }
    });

    it('blocks deleting non-DRAFT financial records (CustomerInvoices SENT, VendorInvoices APPROVED) even for Admin', async () => {
        const d1 = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoices(${invSentId})`, undefined, adminToken);
        assert.strictEqual(d1.status, 409, `Expected 409 for deleting SENT CustomerInvoice, got ${d1.status}`);
        const d2 = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/VendorInvoices(${vinvAppId})`, undefined, adminToken);
        assert.strictEqual(d2.status, 409, `Expected 409 for deleting APPROVED VendorInvoice, got ${d2.status}`);
    });
});
