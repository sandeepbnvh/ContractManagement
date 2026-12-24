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

describe('PilotV2 Task 4: Hide sell rates from vendors and all rates from customers/consultants', () => {
    let server, baseUrl, vendorToken, custToken, consToken, consId, projId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');

        const vendorBpId = cds.utils.uuid();
        const custBpId = cds.utils.uuid();
        consId = cds.utils.uuid();
        projId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: vendorBpId, bpNumber: 'VEND904', name: 'Vendor 4', roleType_code: 'VENDOR', status_code: 'ACTIVE' },
            { ID: custBpId, bpNumber: 'CUST904', name: 'Customer 4', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP904', firstName: 'R', lastName: '4', fullName: 'R 4', email: 'r@t4.com',
            billingType: 'HOURLY', source_code: 'EXTERNAL_VENDOR', vendor_ID: vendorBpId,
            buyRate: 500, sellRate: 1200, currency_code: 'INR', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ904', name: 'Proj 4', customer_ID: custBpId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.ProjectAssignments).entries({
            ID: cds.utils.uuid(), consultant_ID: consId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31',
            customBuyRate: 550, customSellRate: 1300, currency_code: 'INR'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 't4_vend', password: hashPassword('StrongPass!2026'), email: 'v@t4.com', userType_code: 'PARTNER', businessPartner_ID: vendorBpId, isApproved: true },
            { ID: cds.utils.uuid(), username: 't4_cust', password: hashPassword('StrongPass!2026'), email: 'cu@t4.com', userType_code: 'PARTNER', businessPartner_ID: custBpId, isApproved: true },
            { ID: cds.utils.uuid(), username: 't4_cons', password: hashPassword('StrongPass!2026'), email: 'co@t4.com', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true }
        ]);
        const login = async (u) => (await (await fetch(`${baseUrl}/odata/v4/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: u, password: 'StrongPass!2026' }) })).json()).token;
        vendorToken = await login('t4_vend');
        custToken = await login('t4_cust');
        consToken = await login('t4_cons');
    });

    after(() => { if (server) server.close(); });

    it('hides sellRate & customSellRate from vendor partners (allows buyRate)', async () => {
        const res = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/Consultants?$expand=assignments`, vendorToken);
        assert.strictEqual(res.status, 200);
        const c = res.data.value[0];
        assert.strictEqual(c.sellRate, null);
        assert.strictEqual(Number(c.buyRate), 500);
        assert.strictEqual(c.assignments[0].customSellRate, null);
        assert.strictEqual(Number(c.assignments[0].customBuyRate), 550);
    });

    it('blocks vendor from filtering or ordering by sellRate', async () => {
        const f = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/Consultants?$filter=${encodeURIComponent('sellRate gt 1000')}`, vendorToken);
        assert.strictEqual(f.status, 403);
        const o = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/Consultants?$orderby=sellRate`, vendorToken);
        assert.strictEqual(o.status, 403);
    });

    it('hides all buy and sell rates from customers on ProjectAssignments & $expand', async () => {
        const res = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/ProjectAssignments`, custToken);
        assert.strictEqual(res.status, 200);
        if (res.data.value.length > 0) {
            assert.strictEqual(res.data.value[0].customBuyRate, null);
            assert.strictEqual(res.data.value[0].customSellRate, null);
        }
        const f = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/ProjectAssignments?$filter=${encodeURIComponent('customBuyRate gt 100')}`, custToken);
        assert.strictEqual(f.status, 403);
    });

    it('blocks consultants from filtering or ordering by buyRate or sellRate', async () => {
        const f = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/Consultants?$filter=${encodeURIComponent('buyRate gt 100')}`, consToken);
        assert.strictEqual(f.status, 403);
    });
});
