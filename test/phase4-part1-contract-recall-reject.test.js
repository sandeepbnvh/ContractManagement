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

test('Part 1: Contract recall and reject (Customer & Vendor contracts)', async (t) => {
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
        const consId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries([
            { ID: custId, bpNumber: 'BP-P1-C', name: 'P1 Customer', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' },
            { ID: vendId, bpNumber: 'BP-P1-V', name: 'P1 Vendor', roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-P1', firstName: 'P1', lastName: 'Cons',
            email: 'p1cons@test.local', vendor_ID: vendId, billingType: 'HOURLY', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 'p1.admin', password: hashPassword('AdminPass!123'), email: 'a@p1.local', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 'p1.cons', password: hashPassword('ConsPass!123'), email: 'c@p1.local', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: cds.utils.uuid(), username: 'p1.cust', password: hashPassword('CustPass!123'), email: 'cu@p1.local', userType_code: 'PARTNER', businessPartner_ID: custId, isApproved: true },
            { ID: cds.utils.uuid(), username: 'p1.vend', password: hashPassword('VendPass!123'), email: 've@p1.local', userType_code: 'PARTNER', businessPartner_ID: vendId, isApproved: true }
        ]);

        const adminH = await login(baseUrl, 'p1.admin', 'AdminPass!123');
        const consH = await login(baseUrl, 'p1.cons', 'ConsPass!123');
        const custH = await login(baseUrl, 'p1.cust', 'CustPass!123');
        const vendH = await login(baseUrl, 'p1.vend', 'VendPass!123');

        const ccId = cds.utils.uuid();
        const vcId = cds.utils.uuid();
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-P1-01', title: 'P1 Cust Contract',
            customer_ID: custId, startDate: '2026-04-01', endDate: '2027-03-31',
            totalValue: 100000, currency_code: 'INR', status_code: 'SUBMITTED'
        });
        await INSERT.into(db.VendorContracts).entries({
            ID: vcId, contractNumber: 'VC-P1-01', title: 'P1 Vend Contract',
            vendor_ID: vendId, startDate: '2026-04-01', endDate: '2027-03-31',
            valueLimit: 80000, currency_code: 'INR', status_code: 'APPROVED'
        });

        await t.test('blocks non-Admin roles from recall and reject (403)', async () => {
            for (const h of [consH, custH, vendH]) {
                const r1 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.recall`, { reason: 'Test' }, h);
                assert.equal(r1.status, 403);
                const r2 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/VendorContracts(${vcId})/ContractingService.reject`, { reason: 'Test' }, h);
                assert.equal(r2.status, 403);
            }
        });

        await t.test('requires mandatory reason for recall and reject (400)', async () => {
            const r1 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.recall`, { reason: '   ' }, adminH);
            assert.equal(r1.status, 400, r1.text);
            const r2 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/VendorContracts(${vcId})/ContractingService.reject`, {}, adminH);
            assert.equal(r2.status, 400, r2.text);
        });

        await t.test('recalls SUBMITTED CustomerContract -> DRAFT and records StatusHistory, requiring re-submit/approve', async () => {
            const r = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.recall`, { reason: 'Need rate adjustment' }, adminH);
            assert.equal(r.status, 200, r.text);
            assert.equal(r.json.status_code, 'DRAFT');

            const hist = await SELECT.from(db.StatusHistory).where({ entityId: ccId, toStatus: 'DRAFT' });
            assert.ok(hist.some(h => h.fromStatus === 'SUBMITTED' && String(h.reason).includes('Need rate adjustment')));

            // Cannot activate directly from DRAFT
            const act = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.activate`, {}, adminH);
            assert.equal(act.status, 409);
        });

        await t.test('rejects APPROVED VendorContract -> DRAFT and records StatusHistory', async () => {
            const r = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/VendorContracts(${vcId})/ContractingService.reject`, { reason: 'Missing GST clause' }, adminH);
            assert.equal(r.status, 200, r.text);
            assert.equal(r.json.status_code, 'DRAFT');

            const hist = await SELECT.from(db.StatusHistory).where({ entityId: vcId, toStatus: 'DRAFT' });
            assert.ok(hist.some(h => h.fromStatus === 'APPROVED' && String(h.reason).includes('Missing GST clause')));
        });

        await t.test('blocks recall and reject from ACTIVE, EXPIRED, TERMINATED (409)', async () => {
            for (const st of ['ACTIVE', 'EXPIRED', 'TERMINATED']) {
                const badId = cds.utils.uuid();
                await INSERT.into(db.CustomerContracts).entries({
                    ID: badId, contractNumber: `CC-P1-${st}`, customer_ID: custId,
                    startDate: '2026-04-01', endDate: '2027-03-31',
                    totalValue: 50000, currency_code: 'INR', status_code: st
                });
                const r1 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${badId})/ContractingService.recall`, { reason: 'Try recall' }, adminH);
                assert.equal(r1.status, 409, `recall from ${st} must fail with 409`);
                const r2 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${badId})/ContractingService.reject`, { reason: 'Try reject' }, adminH);
                assert.equal(r2.status, 409, `reject from ${st} must fail with 409`);
            }
        });

        await t.test('blocks recall when POs or invoices exist against the contract (409)', async () => {
            const poContractId = cds.utils.uuid();
            await INSERT.into(db.CustomerContracts).entries({
                ID: poContractId, contractNumber: 'CC-P1-PO', customer_ID: custId,
                startDate: '2026-04-01', endDate: '2027-03-31',
                totalValue: 50000, currency_code: 'INR', status_code: 'APPROVED'
            });
            await INSERT.into(db.CustomerPOs).entries({
                ID: cds.utils.uuid(), poNumber: 'CPO-P1-01', date: '2026-04-02',
                customerContract_ID: poContractId, status_code: 'DRAFT'
            });
            const rPo = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${poContractId})/ContractingService.recall`, { reason: 'Blocked by PO' }, adminH);
            assert.equal(rPo.status, 409, rPo.text);

            const invContractId = cds.utils.uuid();
            await INSERT.into(db.VendorContracts).entries({
                ID: invContractId, contractNumber: 'VC-P1-INV', vendor_ID: vendId,
                startDate: '2026-04-01', endDate: '2027-03-31',
                valueLimit: 50000, currency_code: 'INR', status_code: 'SUBMITTED'
            });
            const vpoId = cds.utils.uuid();
            await INSERT.into(db.VendorPOs).entries({
                ID: vpoId, poNumber: 'VPO-P1-01', date: '2026-04-02',
                vendorContract_ID: invContractId, status_code: 'APPROVED'
            });
            await INSERT.into(db.VendorInvoices).entries({
                ID: cds.utils.uuid(), invoiceNumber: 'VINV-P1-01', vendor_ID: vendId,
                vendorContract_ID: invContractId, vendorPO_ID: vpoId,
                totalAmount: 1000, currency_code: 'INR', status_code: 'DRAFT'
            });
            const rInv = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/VendorContracts(${invContractId})/ContractingService.recall`, { reason: 'Blocked by Invoice' }, adminH);
            assert.equal(rInv.status, 409, rInv.text);
        });
    } finally {
        if (server && server.close) server.close();
    }
});
