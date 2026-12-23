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

describe('Phase 1.2: Deny-by-default authorization & ABAC scoping', () => {
    let server;
    let baseUrl;
    let consToken;
    let orphanConsToken;
    let partnerAToken;
    let orphanPartnerToken;
    let secretContractId;
    let secretProjectId;
    let ownProjectId;
    let otherConsId;
    let ownConsId;
    let bpAId;
    let bpBId;
    let adminNoteId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        bpAId = cds.utils.uuid();
        bpBId = cds.utils.uuid();
        ownConsId = cds.utils.uuid();
        otherConsId = cds.utils.uuid();
        ownProjectId = cds.utils.uuid();
        secretProjectId = cds.utils.uuid();
        secretContractId = cds.utils.uuid();
        adminNoteId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: bpAId, bpNumber: 'CUST0001', name: 'Alpha Corp', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' },
            { ID: bpBId, bpNumber: 'CUST0002', name: 'Beta Secret Corp', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Consultants).entries([
            { ID: ownConsId, employeeId: 'EMP0001', firstName: 'Own', lastName: 'Cons', fullName: 'EMP0001 - Own Cons', email: 'own@test.com', status_code: 'ACTIVE', billingType: 'HOURLY' },
            { ID: otherConsId, employeeId: 'EMP0002', firstName: 'Other', lastName: 'Cons', fullName: 'EMP0002 - Other Cons', email: 'other@test.com', status_code: 'ACTIVE', billingType: 'HOURLY' }
        ]);
        await INSERT.into(db.Projects).entries([
            { ID: ownProjectId, projectCode: 'PRJ20260001', name: 'Assigned Project', customer_ID: bpAId, status_code: 'ACTIVE' },
            { ID: secretProjectId, projectCode: 'PRJ20260002', name: 'Secret Project', customer_ID: bpBId, status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.ProjectAssignments).entries([
            { ID: cds.utils.uuid(), project_ID: ownProjectId, consultant_ID: ownConsId, startDate: '2026-01-01', endDate: '2026-12-31' }
        ]);
        await INSERT.into(db.CustomerContracts).entries([
            { ID: secretContractId, contractNumber: 'CC20269999', customer_ID: bpBId, project_ID: secretProjectId, totalValue: 999999, currency_code: 'USD', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.CustomerInvoices).entries([
            { ID: cds.utils.uuid(), invoiceNumber: 'CINV20269999', customer_ID: bpBId, totalAmount: 555555, currency_code: 'USD', status_code: 'SENT' }
        ]);
        await INSERT.into(db.Notes).entries([
            { ID: adminNoteId, refType: 'CustomerContract', refId: secretContractId, content: 'Top secret note', author: 'admin_user' }
        ]);
        await INSERT.into(db.Attachments).entries([
            { ID: cds.utils.uuid(), refType: 'CustomerContract', refId: secretContractId, fileName: 'secret.pdf', uploadedBy: 'admin_user' }
        ]);

        const pw = hashPassword('StrongPass!2026');
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 'auth_cons', password: pw, email: 'c@t.com', userType_code: 'CONSULTANT', consultant_ID: ownConsId, isApproved: true },
            { ID: cds.utils.uuid(), username: 'auth_orphan_cons', password: pw, email: 'oc@t.com', userType_code: 'CONSULTANT', consultant_ID: null, isApproved: true },
            { ID: cds.utils.uuid(), username: 'auth_partner_a', password: pw, email: 'pa@t.com', userType_code: 'PARTNER', businessPartner_ID: bpAId, isApproved: true },
            { ID: cds.utils.uuid(), username: 'auth_orphan_partner', password: pw, email: 'op@t.com', userType_code: 'PARTNER', businessPartner_ID: null, isApproved: true }
        ]);

        const login = async (u) => (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: u, password: 'StrongPass!2026' })).data.token;
        consToken = await login('auth_cons');
        orphanConsToken = await login('auth_orphan_cons');
        partnerAToken = await login('auth_partner_a');
        // Directly sign orphan partner JWT since login blocks unlinked PARTNER
        const { generateJWT } = require('../srv/handlers/auth-helper');
        orphanPartnerToken = generateJWT({ username: 'auth_orphan_partner', userType: 'PARTNER', consultantId: null, businessPartnerId: null });
    });

    after(() => {
        if (server) server.close();
    });

    it('denies Consultant access to contracts, invoices, POs, and partner lookups (403)', async () => {
        for (const url of [
            '/odata/v4/contracts/CustomerContracts',
            '/odata/v4/contracts/VendorContracts',
            '/odata/v4/contracts/BusinessPartners',
            '/odata/v4/billing/CustomerInvoices',
            '/odata/v4/billing/VendorInvoices',
            '/odata/v4/billing/CustomerContracts',
            '/odata/v4/billing/VendorContracts',
            '/odata/v4/billing/BusinessPartners',
            '/odata/v4/master-data/BusinessPartners',
            '/odata/v4/auth/BusinessPartners',
            '/odata/v4/auth/Consultants'
        ]) {
            const res = await reqJson(baseUrl, 'GET', url, undefined, { Authorization: `Bearer ${consToken}` });
            assert.strictEqual(res.status, 403, `Expected 403 for Consultant on ${url}, got ${res.status}`);
        }
    });

    it('scopes Consultant Projects to only assigned projects and zeros financial totals in DashboardOverview', async () => {
        const projRes = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/Projects', undefined, { Authorization: `Bearer ${consToken}` });
        assert.strictEqual(projRes.status, 200);
        assert.strictEqual(projRes.data.value.length, 1);
        assert.strictEqual(projRes.data.value[0].ID, ownProjectId);

        const dashRes = await reqJson(baseUrl, 'GET', '/odata/v4/analytics/DashboardOverview', undefined, { Authorization: `Bearer ${consToken}` });
        assert.strictEqual(dashRes.status, 200);
        const d = dashRes.data.value[0];
        assert.strictEqual(Number(d.totalCustomerValue), 0);
        assert.strictEqual(Number(d.totalVendorLimit), 0);
        assert.strictEqual(Number(d.totalCustomerInvoices), 0);
        assert.strictEqual(Number(d.totalVendorInvoices), 0);
        assert.strictEqual(Number(d.activeContractsCount), 0);
    });

    it('returns empty results for Consultant with missing consultantId', async () => {
        const h = { Authorization: `Bearer ${orphanConsToken}` };
        for (const url of [
            '/odata/v4/master-data/Consultants',
            '/odata/v4/master-data/ProjectAssignments',
            '/odata/v4/master-data/Projects',
            '/odata/v4/billing/TimesheetHeaders',
            '/odata/v4/billing/Timesheets',
            '/odata/v4/collaboration/Notes',
            '/odata/v4/collaboration/Attachments'
        ]) {
            const r = await reqJson(baseUrl, 'GET', url, undefined, h);
            if (r.status === 200) {
                assert.strictEqual(r.data.value.length, 0, `Expected 0 rows for orphan consultant on ${url}`);
            } else {
                assert.strictEqual(r.status, 403, `Expected 200/0 or 403 on ${url}, got ${r.status}`);
            }
        }
    });

    it('returns empty results for Partner with missing businessPartnerId', async () => {
        const h = { Authorization: `Bearer ${orphanPartnerToken}` };
        for (const url of [
            '/odata/v4/master-data/BusinessPartners',
            '/odata/v4/master-data/Consultants',
            '/odata/v4/contracts/CustomerContracts',
            '/odata/v4/contracts/VendorContracts',
            '/odata/v4/billing/CustomerInvoices',
            '/odata/v4/billing/VendorInvoices',
            '/odata/v4/collaboration/Notes',
            '/odata/v4/collaboration/Attachments'
        ]) {
            const r = await reqJson(baseUrl, 'GET', url, undefined, h);
            if (r.status === 200) {
                assert.strictEqual(r.data.value.length, 0, `Expected 0 rows for orphan partner on ${url}`);
            } else {
                assert.strictEqual(r.status, 403, `Expected 200/0 or 403 on ${url}, got ${r.status}`);
            }
        }
    });

    it('scopes Notes and Attachments and blocks cross-user delete', async () => {
        const cNotes = await reqJson(baseUrl, 'GET', '/odata/v4/collaboration/Notes', undefined, { Authorization: `Bearer ${consToken}` });
        assert.strictEqual(cNotes.status, 200);
        assert.strictEqual(cNotes.data.value.length, 0);

        const cAtt = await reqJson(baseUrl, 'GET', '/odata/v4/collaboration/Attachments', undefined, { Authorization: `Bearer ${consToken}` });
        assert.strictEqual(cAtt.status, 200);
        assert.strictEqual(cAtt.data.value.length, 0);

        const pNotes = await reqJson(baseUrl, 'GET', '/odata/v4/collaboration/Notes', undefined, { Authorization: `Bearer ${partnerAToken}` });
        assert.strictEqual(pNotes.status, 200);
        assert.strictEqual(pNotes.data.value.length, 0);

        const delNote = await reqJson(baseUrl, 'DELETE', `/odata/v4/collaboration/Notes(${adminNoteId})`, undefined, { Authorization: `Bearer ${partnerAToken}` });
        assert.strictEqual(delNote.status, 403);
    });

    it('does not leak secret contract/invoice data to Consultant in askAssistant', async () => {
        const aiRes = await reqJson(baseUrl, 'POST', '/odata/v4/analytics/askAssistant', {
            prompt: 'Give me an executive summary of all contracts and invoices'
        }, { Authorization: `Bearer ${consToken}` });
        assert.strictEqual(aiRes.status, 200);
        assert.ok(!aiRes.data.answer.includes('CC20269999'), 'Must not leak contract number to Consultant');
        assert.ok(!aiRes.data.answer.includes('999,999'), 'Must not leak contract value to Consultant');
        assert.ok(!aiRes.data.answer.includes('555,555'), 'Must not leak invoice amount to Consultant');
    });
});
