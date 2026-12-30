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

describe('PilotV2 Task 2: Consultants can only edit/delete own DRAFT or REJECTED timesheets', () => {
    let server, baseUrl, consToken, hdrApprovedId, entryApprovedId, hdrDraftId, entryDraftId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');

        const bpId = cds.utils.uuid();
        const projId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        hdrApprovedId = cds.utils.uuid();
        entryApprovedId = cds.utils.uuid();
        hdrDraftId = cds.utils.uuid();
        entryDraftId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({ ID: bpId, bpNumber: 'CUST902', name: 'T2 Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' });
        await INSERT.into(db.Consultants).entries({ ID: consId, employeeId: 'EMP902', firstName: 'Jane', lastName: 'T2', fullName: 'Jane T2', email: 'j@t2.com', billingType: 'HOURLY', status_code: 'ACTIVE' });
        await INSERT.into(db.Projects).entries({ ID: projId, projectCode: 'PRJ902', name: 'T2 Proj', customer_ID: bpId, startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE' });
        await INSERT.into(db.ProjectAssignments).entries({
            ID: cds.utils.uuid(), consultant_ID: consId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: cds.utils.uuid(), contractNumber: 'CC-902', title: 'T2 Contract',
            customer_ID: bpId, project_ID: projId, status_code: 'ACTIVE',
            totalValue: 100000, currency_code: 'INR', startDate: '2026-01-01', endDate: '2026-12-31'
        });
        await INSERT.into(db.TimesheetHeaders).entries([
            { ID: hdrApprovedId, timesheetNumber: 'TS902A', consultant_ID: consId, billingType: 'HOURLY', status_code: 'APPROVED' },
            { ID: hdrDraftId, timesheetNumber: 'TS902D', consultant_ID: consId, billingType: 'HOURLY', status_code: 'DRAFT' }
        ]);
        await INSERT.into(db.Timesheets).entries([
            { ID: entryApprovedId, header_ID: hdrApprovedId, consultant_ID: consId, project_ID: projId, date: '2026-06-01', hoursWorked: 8, taskDetails: 'Approved work', status_code: 'APPROVED' },
            { ID: entryDraftId, header_ID: hdrDraftId, consultant_ID: consId, project_ID: projId, date: '2026-06-02', hoursWorked: 4, taskDetails: 'Draft work', status_code: 'DRAFT' }
        ]);
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't2_cons', password: hashPassword('StrongPass!2026'),
            email: 'j@t2.com', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true
        });
        consToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't2_cons', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('blocks Consultant from PATCHing hours or DELETEing an APPROVED timesheet entry', async () => {
        const p = await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/Timesheets(${entryApprovedId})`, { hoursWorked: 12 }, consToken);
        assert.strictEqual(p.status, 403);
        const d = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/Timesheets(${entryApprovedId})`, undefined, consToken);
        assert.strictEqual(d.status, 403);
        const dh = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/TimesheetHeaders(${hdrApprovedId})`, undefined, consToken);
        assert.strictEqual(dh.status, 403);
    });

    it('allows Consultant to PATCH and DELETE their own DRAFT timesheet entry', async () => {
        const p = await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/Timesheets(${entryDraftId})`, { hoursWorked: 6 }, consToken);
        assert.strictEqual(p.status, 200);
        const d = await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/Timesheets(${entryDraftId})`, undefined, consToken);
        assert.ok([200, 204].includes(d.status));
    });
});
