'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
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
    let json = null;
    try { json = JSON.parse(text); } catch { /* ignore */ }
    return { status: res.status, json, text, headers: res.headers };
}

async function login(baseUrl, username, password) {
    const res = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username, password });
    assert.equal(res.status, 200, res.text);
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    const cookie = setCookies.map(c => c.split(';')[0]).join('; ');
    const xsrfCookie = setCookies.find(c => c.startsWith('XSRF-TOKEN='));
    const xsrf = xsrfCookie ? decodeURIComponent(xsrfCookie.split(';')[0].split('=')[1]) : '';
    return { Cookie: cookie, 'X-CSRF-Token': xsrf };
}

test('Part 2: Copy items on renewal, store renewedFromContract_ID, and report header vs items difference', async (t) => {
    process.chdir(path.resolve(__dirname, '..'));
    cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
    require('../srv/server');
    const server = await cds.server({ port: 0 });
    await cds.deploy(['db', 'srv']).to(cds.db);
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        const db = cds.entities('contractmanagement');
        const custId = cds.utils.uuid();
        const vendId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries([
            { ID: custId, bpNumber: 'BP-P2-C', name: 'P2 Customer', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' },
            { ID: vendId, bpNumber: 'BP-P2-V', name: 'P2 Vendor', roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' }
        ]);
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 'p2.admin', password: hashPassword('AdminPass!123'), email: 'a@p2.local', userType_code: 'ADMIN', isApproved: true }
        ]);
        const adminH = await login(baseUrl, 'p2.admin', 'AdminPass!123');

        await t.test('CustomerContract renew copies all items with new IDs, sets renewedFromContract_ID, and blocks duplicate renew', async () => {
            const ccId = cds.utils.uuid();
            const item1Id = cds.utils.uuid();
            const item2Id = cds.utils.uuid();
            await INSERT.into(db.CustomerContracts).entries({
                ID: ccId, contractNumber: 'CC-P2-01', description: 'Original Cust MSA',
                customer_ID: custId, startDate: '2026-04-01', endDate: '2027-03-31',
                totalValue: 100000, currency_code: 'INR', status_code: 'ACTIVE'
            });
            await INSERT.into(db.CustomerContractItems).entries([
                { ID: item1Id, contract_ID: ccId, itemNumber: '10', description: 'Dev', billingModel: 'TIME_MATERIAL', targetValue: 60000, currency_code: 'INR' },
                { ID: item2Id, contract_ID: ccId, itemNumber: '20', description: 'QA', billingModel: 'FIXED_PRICE', targetValue: 40000, currency_code: 'INR' }
            ]);

            const r1 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.renew`, {
                newEndDate: '2028-03-31', reason: 'Annual renewal'
            }, adminH);
            assert.equal(r1.status, 200, r1.text);
            assert.equal(r1.json.status_code, 'DRAFT');
            assert.equal(r1.json.renewedFromContract_ID, ccId, 'Must store source contract ID in renewedFromContract_ID');

            const newItems = await SELECT.from(db.CustomerContractItems).where({ contract_ID: r1.json.ID }).orderBy('itemNumber');
            assert.equal(newItems.length, 2, 'Both items must be copied to renewed contract');
            assert.notEqual(newItems[0].ID, item1Id);
            assert.notEqual(newItems[1].ID, item2Id);
            assert.equal(newItems[0].description, 'Dev');
            assert.equal(Number(newItems[0].targetValue), 60000);
            assert.equal(newItems[1].billingModel, 'FIXED_PRICE');

            // Edit description on renewed contract — duplicate renew must STILL be blocked via renewedFromContract_ID
            await UPDATE(db.CustomerContracts).set({ description: 'Edited description' }).where({ ID: r1.json.ID });
            const rDup = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.renew`, {
                newEndDate: '2028-03-31', reason: 'Duplicate'
            }, adminH);
            assert.equal(rDup.status, 409, rDup.text);
        });

        await t.test('VendorContract renew copies items and notifies user when header total differs from items sum', async () => {
            const vcId = cds.utils.uuid();
            const vItem1 = cds.utils.uuid();
            const vItem2 = cds.utils.uuid();
            await INSERT.into(db.VendorContracts).entries({
                ID: vcId, contractNumber: 'VC-P2-01', description: 'Original Vend SOW',
                vendor_ID: vendId, startDate: '2026-04-01', endDate: '2027-03-31',
                valueLimit: 50000, currency_code: 'INR', status_code: 'EXPIRED'
            });
            await INSERT.into(db.VendorContractItems).entries([
                { ID: vItem1, contract_ID: vcId, itemNumber: '10', description: 'Infra', targetValue: 30000, currency_code: 'INR' },
                { ID: vItem2, contract_ID: vcId, itemNumber: '20', description: 'Support', targetValue: 20000, currency_code: 'INR' }
            ]);

            const r1 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/VendorContracts(${vcId})/ContractingService.renew`, {
                newEndDate: '2028-03-31', newValueLimit: 70000, reason: 'Renew with higher cap'
            }, adminH);
            assert.equal(r1.status, 200, r1.text);
            assert.equal(r1.json.renewedFromContract_ID, vcId);
            assert.equal(Number(r1.json.valueLimit), 70000);

            const newItems = await SELECT.from(db.VendorContractItems).where({ contract_ID: r1.json.ID }).orderBy('itemNumber');
            assert.equal(newItems.length, 2);
            assert.notEqual(newItems[0].ID, vItem1);

            const sapMessages = r1.headers.get('sap-messages') || '';
            assert.match(sapMessages, /50000|70000|differ/i, `Expected sap-messages warning about header vs items difference, got: ${sapMessages}`);
        });
    } finally {
        if (server && server.close) server.close();
    }
});
