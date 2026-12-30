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

test('Part 3: Versioned contract amendments workflow, item ID preservation, four-eyes approval, and snapshots', async (t) => {
    process.chdir(path.resolve(__dirname, '..'));
    cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
    require('../srv/server');
    const server = await cds.server({ port: 0 });
    await cds.deploy(['db', 'srv']).to(cds.db);
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        const db = cds.entities('contractmanagement');
        const custId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries({
            ID: custId, bpNumber: 'BP-P3-C', name: 'P3 Customer',
            roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 'p3.admin1', password: hashPassword('AdminPass!123'), email: 'a1@p3.local', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 'p3.admin2', password: hashPassword('AdminPass!123'), email: 'a2@p3.local', userType_code: 'ADMIN', isApproved: true }
        ]);
        const admin1H = await login(baseUrl, 'p3.admin1', 'AdminPass!123');
        const admin2H = await login(baseUrl, 'p3.admin2', 'AdminPass!123');

        const ccId = cds.utils.uuid();
        const item1Id = cds.utils.uuid();
        const item2Id = cds.utils.uuid();
        const poId = cds.utils.uuid();
        const invId = cds.utils.uuid();

        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-P3-01', description: 'Live MSA',
            customer_ID: custId, startDate: '2026-04-01', endDate: '2027-03-31',
            totalValue: 100000, currency_code: 'INR', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries([
            { ID: item1Id, contract_ID: ccId, itemNumber: '10', description: 'Core Dev', billingModel: 'TIME_MATERIAL', targetValue: 60000, currency_code: 'INR' },
            { ID: item2Id, contract_ID: ccId, itemNumber: '20', description: 'Optional QA', billingModel: 'FIXED_PRICE', targetValue: 40000, currency_code: 'INR' }
        ]);
        await INSERT.into(db.CustomerPOs).entries({
            ID: poId, poNumber: 'CPO-P3-01', date: '2026-04-05', customerContract_ID: ccId, status_code: 'APPROVED'
        });
        await INSERT.into(db.CustomerPOItems).entries({
            ID: cds.utils.uuid(), po_ID: poId, itemNumber: '10', contractItem_ID: item1Id, allocatedAmount: 50000, currency_code: 'INR'
        });
        await INSERT.into(db.CustomerInvoices).entries({
            ID: invId, invoiceNumber: 'CINV26270001', customer_ID: custId, customerContract_ID: ccId,
            billingPeriodEnd: '2026-04-30', dueDate: '2026-05-30',
            totalAmount: 20000, subtotalAmount: 20000, taxableAmount: 20000, currency_code: 'INR', status_code: 'SENT'
        });
        await INSERT.into(db.CustomerInvoiceItems).entries({
            ID: cds.utils.uuid(), invoice_ID: invId, itemNumber: '10', customerContractItem_ID: item1Id,
            description: 'April Dev', quantity: 10, rate: 2000, amount: 20000, taxableAmount: 20000, lineTotal: 20000
        });

        let amdId;

        await t.test('requires effectiveDate and reason on amend, and leaves live contract unchanged', async () => {
            const noEff = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.amend`, {
                newTotalValue: 120000, reason: 'Add scope'
            }, admin1H);
            assert.equal(noEff.status, 400, noEff.text);

            const res = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.amend`, {
                effectiveDate: '2026-06-01', newEndDate: '2027-06-30', newTotalValue: 130000, reason: 'Extend scope and term'
            }, admin1H);
            assert.equal(res.status, 200, res.text);
            assert.equal(res.json.status_code, 'DRAFT');
            amdId = res.json.ID;

            // Live contract must still be unchanged!
            const live = await SELECT.one.from(db.CustomerContracts).where({ ID: ccId });
            assert.equal(Number(live.totalValue), 100000);
            assert.equal(live.endDate, '2027-03-31');

            // Only one open amendment per contract
            const dup = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.amend`, {
                effectiveDate: '2026-06-01', newTotalValue: 110000, reason: 'Second open amendment'
            }, admin1H);
            assert.equal(dup.status, 409, dup.text);
        });

        await t.test('protects invoiced/ordered item from REMOVE or below-used reduction, allows ADD/MODIFY/REMOVE unused', async () => {
            const amdItems = await SELECT.from(db.ContractAmendmentItems).where({ amendment_ID: amdId }).orderBy('itemNumber');
            assert.equal(amdItems.length, 2);
            const aItem1 = amdItems.find(i => i.sourceItemId === item1Id);
            const aItem2 = amdItems.find(i => i.sourceItemId === item2Id);

            // Cannot REMOVE item1 (has 50,000 PO + 20,000 invoice)
            const badRem = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/ContractAmendmentItems(${aItem1.ID})`, {
                actionType: 'REMOVE'
            }, admin1H);
            assert.equal(badRem.status, 409, badRem.text);

            // Cannot reduce item1 below 50,000 PO allocation
            const badRed = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/ContractAmendmentItems(${aItem1.ID})`, {
                actionType: 'MODIFY', targetValue: 40000
            }, admin1H);
            assert.equal(badRed.status, 409, badRed.text);

            // MODIFY item1 -> 80,000, REMOVE unused item2, ADD item 30 -> 50,000 (sum = 130,000 <= proposedValue 130,000)
            const mod1 = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/ContractAmendmentItems(${aItem1.ID})`, {
                actionType: 'MODIFY', targetValue: 80000, description: 'Core Dev Expanded'
            }, admin1H);
            assert.equal(mod1.status, 200, mod1.text);

            const rem2 = await reqJson(baseUrl, 'PATCH', `/odata/v4/contracts/ContractAmendmentItems(${aItem2.ID})`, {
                actionType: 'REMOVE'
            }, admin1H);
            assert.equal(rem2.status, 200, rem2.text);

            const add3 = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendmentItems`, {
                amendment_ID: amdId, actionType: 'ADD', itemNumber: '30',
                description: 'AI Module', billingModel: 'FIXED_PRICE', targetValue: 50000, currency_code: 'INR'
            }, admin1H);
            assert.equal(add3.status, 201, add3.text);
        });

        await t.test('enforces four-eyes approval (different Admin), applies changes keeping item IDs, records snapshots, and leaves issued invoice intact', async () => {
            const sub = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.submit`, {
                reason: 'Ready for review'
            }, admin1H);
            assert.equal(sub.status, 200, sub.text);
            assert.equal(sub.json.status_code, 'SUBMITTED');

            // Same admin cannot approve when ALLOW_SELF_APPROVAL is off
            const selfApp = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.approve`, {
                reason: 'Self approve'
            }, admin1H);
            assert.equal(selfApp.status, 403, selfApp.text);

            // Different admin approves
            const app = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.approve`, {
                reason: 'Approved by second admin'
            }, admin2H);
            assert.equal(app.status, 200, app.text);
            assert.equal(app.json.status_code, 'APPROVED');

            // Concurrent apply: only one succeeds, other gets 409
            const [ap1, ap2] = await Promise.all([
                reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.apply`, { reason: 'Execute' }, admin2H),
                reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${amdId})/ContractingService.apply`, { reason: 'Execute dup' }, admin2H)
            ]);
            const statuses = [ap1.status, ap2.status].sort((a, b) => a - b);
            assert.deepEqual(statuses, [200, 409], `Expected [200, 409], got ${statuses.join(',')}`);

            // Live contract updated
            const live = await SELECT.one.from(db.CustomerContracts).where({ ID: ccId });
            assert.equal(Number(live.totalValue), 130000);
            assert.equal(live.endDate, '2027-06-30');

            // Existing item1 kept its original ID!
            const liveItems = await SELECT.from(db.CustomerContractItems).where({ contract_ID: ccId }).orderBy('itemNumber');
            assert.equal(liveItems.length, 2);
            assert.equal(liveItems[0].ID, item1Id, 'Existing item MUST keep its original ID so POs/invoices stay linked');
            assert.equal(Number(liveItems[0].targetValue), 80000);
            assert.equal(liveItems[1].itemNumber, '30');

            // Snapshots recorded
            const amdRow = await SELECT.one.from(db.ContractAmendments).where({ ID: amdId });
            assert.ok(amdRow.beforeSnapshotJson && amdRow.afterSnapshotJson);
            assert.equal(Number(JSON.parse(amdRow.beforeSnapshotJson).header.totalValue), 100000);
            assert.equal(Number(JSON.parse(amdRow.afterSnapshotJson).header.totalValue), 130000);

            // Issued invoice completely untouched
            const invRow = await SELECT.one.from(db.CustomerInvoices).where({ ID: invId });
            assert.equal(Number(invRow.totalAmount), 20000);
        });

        await t.test('supports VendorContract amendments, enforces header >= items sum, and audits ALLOW_SELF_APPROVAL override', async () => {
            const vendId = cds.utils.uuid();
            const vcId = cds.utils.uuid();
            const vItemId = cds.utils.uuid();
            await INSERT.into(db.BusinessPartners).entries({
                ID: vendId, bpNumber: 'BP-P3-V', name: 'P3 Vendor',
                roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
            });
            await INSERT.into(db.VendorContracts).entries({
                ID: vcId, contractNumber: 'VC-P3-01', description: 'Live Vendor SOW',
                vendor_ID: vendId, startDate: '2026-04-01', endDate: '2027-03-31',
                valueLimit: 50000, currency_code: 'INR', status_code: 'ACTIVE'
            });
            await INSERT.into(db.VendorContractItems).entries({
                ID: vItemId, contract_ID: vcId, itemNumber: '10', description: 'Vendor Staffing', targetValue: 50000, currency_code: 'INR'
            });

            // Header value < items sum must fail with 400
            const badSum = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/VendorContracts(${vcId})/ContractingService.amend`, {
                effectiveDate: '2026-06-01', newValueLimit: 40000, reason: 'Below items sum'
            }, admin1H);
            assert.equal(badSum.status, 400, badSum.text);

            const amdRes = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/VendorContracts(${vcId})/ContractingService.amend`, {
                effectiveDate: '2026-06-01', newValueLimit: 75000, reason: 'Increase vendor cap'
            }, admin1H);
            assert.equal(amdRes.status, 200, amdRes.text);
            const vAmdId = amdRes.json.ID;

            const sub = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${vAmdId})/ContractingService.submit`, {}, admin1H);
            assert.equal(sub.status, 200, sub.text);

            // Enable pilot self-approval override temporarily
            process.env.ALLOW_SELF_APPROVAL = 'true';
            try {
                const app = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/ContractAmendments(${vAmdId})/ContractingService.approve`, {
                    reason: 'Pilot single-admin approval'
                }, admin1H);
                assert.equal(app.status, 200, app.text);
                assert.equal(app.json.selfApprovalOverride, true);
                const hist = await SELECT.one.from(db.StatusHistory).where({ entityId: vAmdId, toStatus: 'APPROVED' });
                assert.match(hist.reason, /SELF_APPROVAL_OVERRIDE/);
            } finally {
                delete process.env.ALLOW_SELF_APPROVAL;
            }
        });
    } finally {
        if (server && server.close) server.close();
    }
});
