'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

async function reqJson(baseUrl, method, urlPath, token) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('PilotV2 Task 3: Scope Projects in every service (including billing/Projects)', () => {
    let server, baseUrl, consToken, partnerAToken, projAId, projBId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');

        const bpAId = cds.utils.uuid();
        const bpBId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        projAId = cds.utils.uuid();
        projBId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: bpAId, bpNumber: 'CUST903A', name: 'Partner A', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' },
            { ID: bpBId, bpNumber: 'CUST903B', name: 'Partner B', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Consultants).entries({ ID: consId, employeeId: 'EMP903', firstName: 'C', lastName: '3', fullName: 'C 3', email: 'c@t3.com', billingType: 'HOURLY', status_code: 'ACTIVE' });
        await INSERT.into(db.Projects).entries([
            { ID: projAId, projectCode: 'PRJ903A', name: 'Project A', customer_ID: bpAId, startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE' },
            { ID: projBId, projectCode: 'PRJ903B', name: 'Project B', customer_ID: bpBId, startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.ProjectAssignments).entries({
            ID: cds.utils.uuid(), consultant_ID: consId, project_ID: projAId, startDate: '2026-01-01', endDate: '2026-12-31'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 't3_cons', password: hashPassword('StrongPass!2026'), email: 'c@t3.com', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: cds.utils.uuid(), username: 't3_partA', password: hashPassword('StrongPass!2026'), email: 'pa@t3.com', userType_code: 'PARTNER', businessPartner_ID: bpAId, isApproved: true }
        ]);
        consToken = (await (await fetch(`${baseUrl}/odata/v4/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 't3_cons', password: 'StrongPass!2026' }) })).json()).token;
        partnerAToken = (await (await fetch(`${baseUrl}/odata/v4/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 't3_partA', password: 'StrongPass!2026' }) })).json()).token;
    });

    after(() => { if (server) server.close(); });

    it('Consultant sees ONLY assigned project in billing/Projects and master-data/Projects', async () => {
        const b = await reqJson(baseUrl, 'GET', '/odata/v4/billing/Projects', consToken);
        assert.strictEqual(b.status, 200);
        assert.deepStrictEqual(b.data.value.map(p => p.ID), [projAId]);

        const m = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/Projects', consToken);
        assert.strictEqual(m.status, 200);
        assert.deepStrictEqual(m.data.value.map(p => p.ID), [projAId]);
    });

    it('Partner A sees ONLY their own project in billing/Projects, contracts/Projects, and master-data/Projects', async () => {
        for (const url of ['/odata/v4/billing/Projects', '/odata/v4/contracts/Projects', '/odata/v4/master-data/Projects']) {
            const res = await reqJson(baseUrl, 'GET', url, partnerAToken);
            assert.strictEqual(res.status, 200);
            assert.deepStrictEqual(res.data.value.map(p => p.ID), [projAId], `Leak detected in ${url}`);
        }
    });
});
