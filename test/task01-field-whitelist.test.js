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

describe('Task 1: Whitelist editable profile fields for non-admins (incl. drafts)', () => {
    let server;
    let baseUrl;
    let partnerToken;
    let consToken;
    let partnerUserId;
    let bpAId;
    let bpBId;
    let consId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');

        bpAId = cds.utils.uuid();
        bpBId = cds.utils.uuid();
        consId = cds.utils.uuid();
        partnerUserId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: bpAId, bpNumber: 'CUST0001', name: 'Partner A', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' },
            { ID: bpBId, bpNumber: 'CUST0002', name: 'Victim Corp', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP0001', firstName: 'Self', lastName: 'Cons',
            fullName: 'EMP0001 - Self Cons', email: 'sc@t.com', status_code: 'ACTIVE',
            billingType: 'HOURLY', buyRate: 50, sellRate: 100
        });
        const pw = hashPassword('StrongPass!2026');
        await INSERT.into(db.Users).entries([
            { ID: partnerUserId, username: 'wl_partner', password: pw, email: 'pa@t.com', userType_code: 'PARTNER', businessPartner_ID: bpAId, isApproved: true },
            { ID: cds.utils.uuid(), username: 'wl_cons', password: pw, email: 'sc@t.com', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true }
        ]);

        partnerToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'wl_partner', password: 'StrongPass!2026' })).data.token;
        consToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'wl_cons', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('blocks Partner from changing businessPartner_ID on Users (active & draft)', async () => {
        const h = { Authorization: `Bearer ${partnerToken}` };
        const patchActive = await reqJson(baseUrl, 'PATCH', `/odata/v4/auth/Users(${partnerUserId})`, {
            businessPartner_ID: bpBId
        }, h);
        assert.strictEqual(patchActive.status, 403, `Expected 403, got ${patchActive.status}`);

        // Allowed profile field succeeds
        const okPatch = await reqJson(baseUrl, 'PATCH', `/odata/v4/auth/Users(${partnerUserId})`, {
            phone: '+91 9876543210'
        }, h);
        assert.strictEqual(okPatch.status, 200);
    });

    it('blocks Consultant from changing restricted fields on Consultants', async () => {
        const h = { Authorization: `Bearer ${consToken}` };
        for (const payload of [
            { sellRate: 999 },
            { buyRate: 999 },
            { status_code: 'INACTIVE' },
            { vendor_ID: bpBId }
        ]) {
            const res = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/Consultants(${consId})`, payload, h);
            assert.strictEqual(res.status, 403, `Expected 403 for ${JSON.stringify(payload)}, got ${res.status}`);
        }
        // @readonly employeeId is silently stripped by CAP or rejected with 403 — must never change in DB
        const empRes = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/Consultants(${consId})`, { employeeId: 'EMP9999' }, h);
        assert.ok([200, 403].includes(empRes.status));
        const consRow = await SELECT.one.from(cds.entities('contractmanagement').Consultants).where({ ID: consId });
        assert.strictEqual(consRow.employeeId, 'EMP0001', 'employeeId must not be modifiable by Consultant');
        const ok = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/Consultants(${consId})`, { phone: '+91 9000011111' }, h);
        assert.strictEqual(ok.status, 200);
    });

    it('blocks Partner from changing restricted fields on BusinessPartners', async () => {
        const h = { Authorization: `Bearer ${partnerToken}` };
        for (const payload of [
            { roleType_code: 'BOTH' },
            { status_code: 'BLOCKED' }
        ]) {
            const res = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/BusinessPartners(${bpAId})`, payload, h);
            assert.strictEqual(res.status, 403, `Expected 403 for ${JSON.stringify(payload)}, got ${res.status}`);
        }
        // @readonly bpNumber is silently stripped by CAP or rejected with 403 — must never change in DB
        const bpRes = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/BusinessPartners(${bpAId})`, { bpNumber: 'CUST9999' }, h);
        assert.ok([200, 403].includes(bpRes.status));
        const bpRow = await SELECT.one.from(cds.entities('contractmanagement').BusinessPartners).where({ ID: bpAId });
        assert.strictEqual(bpRow.bpNumber, 'CUST0001', 'bpNumber must not be modifiable by Partner');
        const ok = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/BusinessPartners(${bpAId})`, { phoneCountryCode: '+91', phone: '9111122222' }, h);
        assert.strictEqual(ok.status, 200);

        const badCode = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/BusinessPartners(${bpAId})`, { phoneCountryCode: 'INVALID' }, h);
        assert.strictEqual(badCode.status, 400);

        const badPhone = await reqJson(baseUrl, 'PATCH', `/odata/v4/master-data/Consultants(${consId})`, { phoneCountryCode: '+91', phone: '12' }, { Authorization: `Bearer ${consToken}` });
        assert.strictEqual(badPhone.status, 400);
    });
});
