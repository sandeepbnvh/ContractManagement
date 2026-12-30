'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

describe('Phase 1 S7: AI assistant opt-in (off by default) and external data redaction', () => {
    let server;
    let baseUrl;
    let adminToken, consToken, custToken, vendToken;
    const origOptIn = process.env.AI_EXTERNAL_LLM_ENABLED;
    const origOpenAi = process.env.OPENAI_API_KEY;
    const origGemini = process.env.GEMINI_API_KEY;
    const origAnthropic = process.env.ANTHROPIC_API_KEY;

    before(async () => {
        delete process.env.AI_EXTERNAL_LLM_ENABLED;
        delete process.env.GEMINI_API_KEY;
        delete process.env.ANTHROPIC_API_KEY;
        process.env.OPENAI_API_KEY = 'sk-test-fake-key-for-optin-check';

        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        require('../srv/server');
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        const custBpId = cds.utils.uuid();
        const vendBpId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries([
            { ID: custBpId, bpNumber: 'CUST-S7', name: 'Cust S7', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' },
            { ID: vendBpId, bpNumber: 'VEND-S7', name: 'Vend S7', roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-S7', firstName: 'S7', lastName: 'Cons',
            email: 's7cons@test.local', billingType: 'HOURLY', status_code: 'ACTIVE',
            vendor_ID: vendBpId, buyRate: 1200, sellRate: 2500, currency_code: 'INR'
        });
        await INSERT.into(db.Notes).entries({
            ID: cds.utils.uuid(), refType: 'BusinessPartner', refId: vendBpId,
            title: 'SECRET_INTERNAL_NOTE', content: 'CONFIDENTIAL_MARGIN_NOTE_999', author: 's7_admin'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 's7_admin', password: hashPassword('StrongAdmin!2026'), email: 'a@t.local', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 's7_cons', password: hashPassword('StrongCons!2026'), email: 'c@t.local', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: cds.utils.uuid(), username: 's7_cust', password: hashPassword('StrongCust!2026'), email: 'cu@t.local', userType_code: 'PARTNER', businessPartner_ID: custBpId, isApproved: true },
            { ID: cds.utils.uuid(), username: 's7_vend', password: hashPassword('StrongVend!2026'), email: 'v@t.local', userType_code: 'PARTNER', businessPartner_ID: vendBpId, isApproved: true }
        ]);

        const login = async (username, password) => {
            const r = await fetch(`${baseUrl}/odata/v4/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            return (await r.json()).token;
        };
        adminToken = await login('s7_admin', 'StrongAdmin!2026');
        consToken = await login('s7_cons', 'StrongCons!2026');
        custToken = await login('s7_cust', 'StrongCust!2026');
        vendToken = await login('s7_vend', 'StrongVend!2026');
    });

    after(() => {
        if (origOptIn === undefined) delete process.env.AI_EXTERNAL_LLM_ENABLED; else process.env.AI_EXTERNAL_LLM_ENABLED = origOptIn;
        if (origOpenAi === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = origOpenAi;
        if (origGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = origGemini;
        if (origAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = origAnthropic;
        if (server) server.close();
    });

    it('S7: does not call external LLM when AI_EXTERNAL_LLM_ENABLED is not true', async () => {
        const origFetch = global.fetch;
        let externalCalled = false;
        global.fetch = async (url, opts) => {
            if (String(url).includes('openai.com') || String(url).includes('anthropic.com') || String(url).includes('googleapis.com')) {
                externalCalled = true;
                return new Response(JSON.stringify({ choices: [{ message: { content: 'external' } }] }), { status: 200 });
            }
            return origFetch(url, opts);
        };
        try {
            for (const token of [adminToken, consToken, custToken, vendToken]) {
                const res = await origFetch(`${baseUrl}/odata/v4/analytics/askAssistant`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                    body: JSON.stringify({ prompt: 'Give me an executive summary' })
                });
                assert.strictEqual(res.status, 200);
                const data = await res.json();
                assert.ok(String(data.mode || '').startsWith('cap-cql-live'), `Expected local mode, got '${data.mode}'`);
            }
            assert.strictEqual(externalCalled, false, 'External LLM must not be called when AI_EXTERNAL_LLM_ENABLED is unset');
        } finally {
            global.fetch = origFetch;
        }
    });

    it('S7: omits internal Notes and omits consultant sellRate/buyRate for non-Admins in external AI context', async () => {
        const { prepareAssistantExecution } = require('../srv/handlers/ai-assistant-handler');
        const adminCtx = await cds.tx({ user: new cds.User({ id: 's7_admin', roles: ['Admin', 'authenticated-user'] }) }, () =>
            prepareAssistantExecution('summary', [], new cds.User({ id: 's7_admin', roles: ['Admin', 'authenticated-user'] }))
        );
        assert.strictEqual(adminCtx.contextSnapshot.recentNotes, undefined, 'Internal notes must not be sent in external AI context');

        const db = cds.entities('contractmanagement');
        const vendBp = await SELECT.one.from(db.BusinessPartners).where({ bpNumber: 'VEND-S7' });
        const vendUser = new cds.User({ id: 's7_vend', roles: ['Partner', 'authenticated-user'], attr: { businessPartnerId: vendBp.ID } });
        const vendCtx = await cds.tx({ user: vendUser }, () =>
            prepareAssistantExecution('summary', [], vendUser)
        );
        assert.strictEqual(vendCtx.contextSnapshot.recentNotes, undefined);
        const snapStr = JSON.stringify(vendCtx.contextSnapshot);
        assert.ok(!snapStr.includes('sellRate') && !snapStr.includes('2500'), 'Vendor Partner AI context must not expose sellRate');
    });
});
