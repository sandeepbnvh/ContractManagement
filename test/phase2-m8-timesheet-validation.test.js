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

describe('Phase 2 M8: Timesheet assignment, date-window, active-contract, and daily-hours validation on CREATE & UPDATE', () => {
    let server, baseUrl, consH;
    let consId, assignedProjId, unassignedProjId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        require('../srv/server');
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        const custBpId = cds.utils.uuid();
        consId = cds.utils.uuid();
        assignedProjId = cds.utils.uuid();
        unassignedProjId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: custBpId, bpNumber: 'CUST-M8', name: 'Cust M8', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-M8', firstName: 'M8', lastName: 'Cons',
            email: 'm8@t.local', billingType: 'HOURLY', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries([
            { ID: assignedProjId, projectCode: 'PRJ-M8-A', name: 'Assigned Proj', customer_ID: custBpId, status_code: 'ACTIVE' },
            { ID: unassignedProjId, projectCode: 'PRJ-M8-U', name: 'Unassigned Proj', customer_ID: custBpId, status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.ProjectAssignments).entries({
            ID: cds.utils.uuid(), consultant_ID: consId, project_ID: assignedProjId,
            startDate: '2026-04-01', endDate: '2026-04-30'
        });
        await INSERT.into(db.CustomerContracts).entries([
            {
                ID: cds.utils.uuid(), contractNumber: 'CC-M8-A', customer_ID: custBpId, project_ID: assignedProjId,
                totalValue: 100000, currency_code: 'INR', status_code: 'ACTIVE', startDate: '2026-04-01', endDate: '2026-04-30'
            },
            {
                ID: cds.utils.uuid(), contractNumber: 'CC-M8-U', customer_ID: custBpId, project_ID: unassignedProjId,
                totalValue: 100000, currency_code: 'INR', status_code: 'ACTIVE', startDate: '2026-04-01', endDate: '2026-04-30'
            }
        ]);
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'm8_cons', password: hashPassword('StrongCons!2026'),
            email: 'm8@t.local', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true
        });
        const lr = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'm8_cons', password: 'StrongCons!2026' });
        consH = { Authorization: `Bearer ${lr.data.token}` };
    });

    after(() => {
        if (server) server.close();
    });

    it('M8: rejects logging time on an unassigned project via TimesheetHeaders and Timesheets', async () => {
        const hdrRes = await reqJson(baseUrl, 'POST', '/odata/v4/billing/TimesheetHeaders', {
            consultant_ID: consId,
            billingType: 'HOURLY',
            week: '2026-04-06',
            items: [{
                consultant_ID: consId, project_ID: unassignedProjId, date: '2026-04-10', hoursWorked: 8, taskDetails: 'Dev work'
            }]
        }, consH);
        assert.strictEqual(hdrRes.status, 400, `Expected 400 for unassigned project on TimesheetHeaders, got ${hdrRes.status}`);

        const entryRes = await reqJson(baseUrl, 'POST', '/odata/v4/billing/Timesheets', {
            consultant_ID: consId, project_ID: unassignedProjId, date: '2026-04-10', hoursWorked: 8, taskDetails: 'Dev work'
        }, consH);
        assert.strictEqual(entryRes.status, 400, `Expected 400 for unassigned project on Timesheets, got ${entryRes.status}`);
    });

    it('M8: rejects out-of-window date and >24 daily hours across entries, allows valid entry', async () => {
        const outWindow = await reqJson(baseUrl, 'POST', '/odata/v4/billing/Timesheets', {
            consultant_ID: consId, project_ID: assignedProjId, date: '2026-05-05', hoursWorked: 8, taskDetails: 'Dev work'
        }, consH);
        assert.strictEqual(outWindow.status, 400);

        const ok1 = await reqJson(baseUrl, 'POST', '/odata/v4/billing/Timesheets', {
            consultant_ID: consId, project_ID: assignedProjId, date: '2026-04-10', hoursWorked: 16, taskDetails: 'Dev work'
        }, consH);
        assert.strictEqual(ok1.status, 201);

        const overDaily = await reqJson(baseUrl, 'POST', '/odata/v4/billing/Timesheets', {
            consultant_ID: consId, project_ID: assignedProjId, date: '2026-04-10', hoursWorked: 10, taskDetails: 'Dev work'
        }, consH);
        assert.strictEqual(overDaily.status, 400, `Expected 400 when daily hours exceed 24, got ${overDaily.status}`);
    });
});
