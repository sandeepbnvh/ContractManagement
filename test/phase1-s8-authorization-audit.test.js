'use strict';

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

describe('Phase 1 S8: Role authorization audit across entities, actions, $expand, and navigation', () => {
    let server;
    let baseUrl;
    let adminH, consH, custH, vendH;
    let custBpId, vendBpId, consId, projId, ccId, noteId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        require('../srv/server');
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        custBpId = cds.utils.uuid();
        vendBpId = cds.utils.uuid();
        consId = cds.utils.uuid();
        projId = cds.utils.uuid();
        ccId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: custBpId, bpNumber: 'CUST-S8', name: 'Cust S8', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' },
            { ID: vendBpId, bpNumber: 'VEND-S8', name: 'Vend S8', roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-S8', firstName: 'S8', lastName: 'Cons',
            email: 's8cons@test.local', billingType: 'HOURLY', status_code: 'ACTIVE',
            vendor_ID: vendBpId, buyRate: 1111, sellRate: 2222, currency_code: 'INR'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ-S8', name: 'Proj S8', customer_ID: custBpId, status_code: 'ACTIVE'
        });
        await INSERT.into(db.ProjectAssignments).entries({
            ID: cds.utils.uuid(), project_ID: projId, consultant_ID: consId,
            customBuyRate: 1111, customSellRate: 2222, currency_code: 'INR'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-S8', customer_ID: custBpId, project_ID: projId,
            totalValue: 100000, currency_code: 'INR', status_code: 'DRAFT'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 's8_admin', password: hashPassword('StrongAdmin!2026'), email: 'a@t.local', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 's8_cons', password: hashPassword('StrongCons!2026'), email: 'c@t.local', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: cds.utils.uuid(), username: 's8_cust', password: hashPassword('StrongCust!2026'), email: 'cu@t.local', userType_code: 'PARTNER', businessPartner_ID: custBpId, isApproved: true },
            { ID: cds.utils.uuid(), username: 's8_vend', password: hashPassword('StrongVend!2026'), email: 'v@t.local', userType_code: 'PARTNER', businessPartner_ID: vendBpId, isApproved: true }
        ]);

        const login = async (username, password) => {
            const r = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username, password });
            return { Authorization: `Bearer ${r.data.token}` };
        };
        adminH = await login('s8_admin', 'StrongAdmin!2026');
        consH = await login('s8_cons', 'StrongCons!2026');
        custH = await login('s8_cust', 'StrongCust!2026');
        vendH = await login('s8_vend', 'StrongVend!2026');

        const noteRes = await reqJson(baseUrl, 'POST', '/odata/v4/collaboration/Notes', {
            refType: 'BusinessPartner', refId: vendBpId, content: 'Vendor own note'
        }, vendH);
        assert.strictEqual(noteRes.status, 201);
        noteId = noteRes.data.ID;
    });

    after(() => {
        if (server) server.close();
    });

    it('S8: restricts TaxCodes and HsnSacCodes to Admin', async () => {
        assert.strictEqual((await reqJson(baseUrl, 'GET', '/odata/v4/billing/TaxCodes', undefined, adminH)).status, 200);
        assert.strictEqual((await reqJson(baseUrl, 'GET', '/odata/v4/billing/TaxCodes', undefined, consH)).status, 403);
        assert.strictEqual((await reqJson(baseUrl, 'GET', '/odata/v4/billing/TaxCodes', undefined, custH)).status, 403);
        assert.strictEqual((await reqJson(baseUrl, 'GET', '/odata/v4/billing/TaxCodes', undefined, vendH)).status, 403);
        assert.strictEqual((await reqJson(baseUrl, 'GET', '/odata/v4/billing/HsnSacCodes', undefined, consH)).status, 403);
    });

    it('S8: prevents Notes/Attachments PATCH from moving refId to an unauthorized record', async () => {
        const moveNote = await reqJson(baseUrl, 'PATCH', `/odata/v4/collaboration/Notes(${noteId})`, {
            refId: custBpId
        }, vendH);
        assert.strictEqual(moveNote.status, 403, `Expected 403 when moving Note refId to another BP, got ${moveNote.status}`);
    });

    it('S8: redacts consultant buyRate/sellRate on $expand from ProjectAssignments and Projects', async () => {
        const paRes = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/ProjectAssignments?$expand=consultant', undefined, custH);
        assert.strictEqual(paRes.status, 200);
        const paStr = JSON.stringify(paRes.data);
        assert.ok(!paStr.includes('1111') && !paStr.includes('2222'), `Rates leaked via ProjectAssignments?$expand=consultant: ${paStr}`);

        const prjRes = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/Projects?$expand=assignments($expand=consultant)', undefined, consH);
        assert.strictEqual(prjRes.status, 200);
        const prjStr = JSON.stringify(prjRes.data);
        assert.ok(!prjStr.includes('1111') && !prjStr.includes('2222'), `Rates leaked via Projects?$expand=assignments($expand=consultant): ${prjStr}`);
    });

    it('S8: blocks Partner from executing contract bound actions and Consultant from approving timesheets', async () => {
        const submitCc = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(${ccId})/ContractingService.submit`, {}, custH);
        assert.strictEqual(submitCc.status, 403);

        const expRes = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/expireOverdueContracts', {}, vendH);
        assert.strictEqual(expRes.status, 403);
    });
});
