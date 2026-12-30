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

describe('Task 11: Contracts lifecycle, active field lock, auto-expire, renew, amend', () => {
    let server, baseUrl, adminToken, bpId, projId, ccId;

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

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP1101', name: 'Lifecycle Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ1101', name: 'Life Proj', customer_ID: bpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC1101', description: 'Initial scope', customer_ID: bpId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 100000, currency_code: 'USD', status_code: 'DRAFT'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't11_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't11_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('runs submit -> approve -> activate -> locks key fields -> amend w/ version -> renew -> terminate', async () => {
        const sub = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.submit`, { reason: 'Ready' }, adminToken);
        assert.strictEqual(sub.status, 200);
        assert.strictEqual(sub.data.status_code, 'SUBMITTED');

        const app = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.approve`, { reason: 'Approved' }, adminToken);
        assert.strictEqual(app.status, 200);
        assert.strictEqual(app.data.status_code, 'APPROVED');

        const act = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.activate`, { reason: 'Effective' }, adminToken);
        assert.strictEqual(act.status, 200);
        assert.strictEqual(act.data.status_code, 'ACTIVE');

        // Key field lock once ACTIVE
        const lockPatch = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/CustomerContracts(${ccId})`, {
            totalValue: 999999
        }, adminToken);
        assert.strictEqual(lockPatch.status, 403, 'Key fields must be locked once ACTIVE');

        // Amend creates a DRAFT versioned amendment (live contract unchanged until approved & applied)
        const amend = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.amend`, {
            effectiveDate: '2026-06-01',
            newEndDate: '2027-06-30',
            newTotalValue: 150000,
            reason: 'Scope extension'
        }, adminToken);
        assert.strictEqual(amend.status, 200);
        assert.strictEqual(amend.data.status_code, 'DRAFT');
        const amdId = amend.data.ID;
        const subAmd = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.submit`, {}, adminToken);
        assert.strictEqual(subAmd.status, 200);
        process.env.ALLOW_SELF_APPROVAL = 'true';
        try {
            const appAmd = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.approve`, { reason: 'Approved' }, adminToken);
            assert.strictEqual(appAmd.status, 200);
        } finally {
            delete process.env.ALLOW_SELF_APPROVAL;
        }
        const applyAmd = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.apply`, { reason: 'Applied' }, adminToken);
        assert.strictEqual(applyAmd.status, 200);

        const updatedLive = await reqJson(baseUrl, 'GET', `/odata/v4/contracts/CustomerContracts(${ccId})`, undefined, adminToken);
        assert.strictEqual(Number(updatedLive.data.totalValue), 150000);
        assert.strictEqual(updatedLive.data.endDate, '2027-06-30');

        const { ContractVersions, StatusHistory } = cds.entities('contractmanagement');
        const versions = await SELECT.from(ContractVersions).where({ contractId: ccId });
        assert.ok(versions.length >= 1, 'ContractVersions snapshot must be recorded');
        const hist = await SELECT.from(StatusHistory).where({ entityId: ccId });
        assert.ok(hist.length >= 3, 'StatusHistory must record submit/approve/activate');

        // Renew creates a new DRAFT renewal contract
        const renew = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.renew`, {
            newStartDate: '2027-07-01',
            newEndDate: '2028-06-30',
            newTotalValue: 180000,
            reason: 'Annual renewal'
        }, adminToken);
        assert.strictEqual(renew.status, 200);
        assert.strictEqual(renew.data.status_code, 'DRAFT');

        // Terminate active contract
        const term = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.terminate`, {
            reason: 'Customer request'
        }, adminToken);
        assert.strictEqual(term.status, 200);
        assert.strictEqual(term.data.status_code, 'TERMINATED');
    });

    it('auto-expires ACTIVE contracts whose endDate is in the past', async () => {
        const db = cds.entities('contractmanagement');
        const pastId = cds.utils.uuid();
        await INSERT.into(db.CustomerContracts).entries({
            ID: pastId, contractNumber: 'CC-PAST-99', description: 'Old', customer_ID: bpId, project_ID: projId,
            startDate: '2024-01-01', endDate: '2025-01-01', totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE'
        });

        const res = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/expireOverdueContracts', {}, adminToken);
        assert.strictEqual(res.status, 200);
        assert.ok(res.data.expiredCount >= 1);

        const row = await SELECT.one.from(db.CustomerContracts).where({ ID: pastId });
        assert.strictEqual(row.status_code, 'EXPIRED');
    });
});
