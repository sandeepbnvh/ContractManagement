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

describe('PilotV2 Task 1: Timesheet submit/approve/reject server actions', () => {
    let server, baseUrl, adminToken, consAToken, consBToken;
    let consAId, consBId, hdrId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');

        const bpId = cds.utils.uuid();
        const projId = cds.utils.uuid();
        consAId = cds.utils.uuid();
        consBId = cds.utils.uuid();
        hdrId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({ ID: bpId, bpNumber: 'CUST901', name: 'T1 Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' });
        await INSERT.into(db.Consultants).entries([
            { ID: consAId, employeeId: 'EMP901', firstName: 'Alice', lastName: 'A', fullName: 'Alice A', email: 'a@t1.com', billingType: 'HOURLY', status_code: 'ACTIVE' },
            { ID: consBId, employeeId: 'EMP902', firstName: 'Bob', lastName: 'B', fullName: 'Bob B', email: 'b@t1.com', billingType: 'HOURLY', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Projects).entries({ ID: projId, projectCode: 'PRJ901', name: 'T1 Proj', customer_ID: bpId, startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE' });
        await INSERT.into(db.TimesheetHeaders).entries({ ID: hdrId, timesheetNumber: 'TS901', consultant_ID: consAId, billingType: 'HOURLY', status_code: 'DRAFT' });
        await INSERT.into(db.Timesheets).entries({ ID: cds.utils.uuid(), header_ID: hdrId, consultant_ID: consAId, project_ID: projId, date: '2026-06-01', hoursWorked: 8, taskDetails: 'Dev', status_code: 'DRAFT' });

        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 't1_admin', password: hashPassword('StrongPass!2026'), email: 'adm@t1.com', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 't1_consA', password: hashPassword('StrongPass!2026'), email: 'a@t1.com', userType_code: 'CONSULTANT', consultant_ID: consAId, isApproved: true },
            { ID: cds.utils.uuid(), username: 't1_consB', password: hashPassword('StrongPass!2026'), email: 'b@t1.com', userType_code: 'CONSULTANT', consultant_ID: consBId, isApproved: true }
        ]);
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't1_admin', password: 'StrongPass!2026' })).data.token;
        consAToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't1_consA', password: 'StrongPass!2026' })).data.token;
        consBToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't1_consB', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('blocks direct PATCH of status_code on TimesheetHeaders (403)', async () => {
        const res = await reqJson(baseUrl, 'PATCH', `/odata/v4/billing/TimesheetHeaders(${hdrId})`, { status_code: 'SUBMITTED' }, consAToken);
        assert.strictEqual(res.status, 403);
    });

    it('allows owner to submit, blocks non-owner submit & consultant approve/reject, requires reason on reject', async () => {
        // Non-owner cannot submit
        const other = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.submit`, {}, consBToken);
        assert.ok([403, 404].includes(other.status), `Expected 403/404 for non-owner, got ${other.status}`);

        // Owner submits
        const sub = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.submit`, {}, consAToken);
        assert.strictEqual(sub.status, 200);
        assert.strictEqual(sub.data.status_code, 'SUBMITTED');

        // Consultant cannot approve or reject
        const badApp = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.approve`, {}, consAToken);
        assert.strictEqual(badApp.status, 403);
        const badRej = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.rejectTimesheet`, { reason: 'no' }, consAToken);
        assert.strictEqual(badRej.status, 403);

        // Admin reject requires reason
        const noReason = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.rejectTimesheet`, { reason: '' }, adminToken);
        assert.strictEqual(noReason.status, 400);

        // Admin rejects with reason -> owner resubmits -> admin approves
        const rej = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.rejectTimesheet`, { reason: 'Fix hours' }, adminToken);
        assert.strictEqual(rej.status, 200);
        assert.strictEqual(rej.data.status_code, 'REJECTED');

        const resub = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.submit`, {}, consAToken);
        assert.strictEqual(resub.status, 200);
        assert.strictEqual(resub.data.status_code, 'SUBMITTED');

        const app = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${hdrId})/BillingService.approve`, { reason: 'Looks good' }, adminToken);
        assert.strictEqual(app.status, 200);
        assert.strictEqual(app.data.status_code, 'APPROVED');
    });
});
