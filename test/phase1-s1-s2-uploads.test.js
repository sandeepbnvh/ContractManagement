'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

const VALID_PNG = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89
]);
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
const HTML_PAYLOAD = Buffer.from('<html><body><script>alert(1)</script></body></html>');

async function reqRaw(baseUrl, method, path, body, headers = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, headers: res.headers, data, raw: text };
}

describe('Phase 1 S1 & S2: Upload validation, magic bytes, CSP, Content-Disposition, and stream size limit', () => {
    let server;
    let baseUrl;
    let adminId, consUserId, consId, custBpId, vendBpId;
    let adminToken, consToken, custToken, vendToken;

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
        adminId = cds.utils.uuid();
        consUserId = cds.utils.uuid();
        const custUserId = cds.utils.uuid();
        const vendUserId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: custBpId, bpNumber: 'CUST-S1', name: 'Cust S1', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' },
            { ID: vendBpId, bpNumber: 'VEND-S1', name: 'Vend S1', roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-S1', firstName: 'S1', lastName: 'Cons',
            email: 's1cons@test.local', billingType: 'HOURLY', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Users).entries([
            { ID: adminId, username: 's1_admin', password: hashPassword('StrongAdmin!2026'), email: 'a@t.local', userType_code: 'ADMIN', isApproved: true },
            { ID: consUserId, username: 's1_cons', password: hashPassword('StrongCons!2026'), email: 'c@t.local', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: custUserId, username: 's1_cust', password: hashPassword('StrongCust!2026'), email: 'cu@t.local', userType_code: 'PARTNER', businessPartner_ID: custBpId, isApproved: true },
            { ID: vendUserId, username: 's1_vend', password: hashPassword('StrongVend!2026'), email: 'v@t.local', userType_code: 'PARTNER', businessPartner_ID: vendBpId, isApproved: true }
        ]);

        const login = async (username, password) => {
            const r = await reqRaw(baseUrl, 'POST', '/odata/v4/auth/login', JSON.stringify({ username, password }), { 'Content-Type': 'application/json' });
            return r.data.token;
        };
        adminToken = await login('s1_admin', 'StrongAdmin!2026');
        consToken = await login('s1_cons', 'StrongCons!2026');
        custToken = await login('s1_cust', 'StrongCust!2026');
        vendToken = await login('s1_vend', 'StrongVend!2026');
    });

    after(() => {
        if (server) server.close();
    });

    it('S1: enables Content-Security-Policy header on responses', async () => {
        const res = await reqRaw(baseUrl, 'GET', '/healthz');
        assert.ok(res.headers.get('content-security-policy'), 'Expected Content-Security-Policy header');
        assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    });

    it('S1: rejects text/html and spoofed image/png on updateProfilePic', async () => {
        const htmlRes = await reqRaw(baseUrl, 'POST', '/odata/v4/auth/updateProfilePic', JSON.stringify({
            userId: consUserId,
            fileName: 'evil.html',
            mimeType: 'text/html',
            content: HTML_PAYLOAD.toString('base64')
        }), { 'Content-Type': 'application/json', Authorization: `Bearer ${consToken}` });
        assert.strictEqual(htmlRes.status, 400, `Expected 400 for text/html, got ${htmlRes.status}`);

        const spoofRes = await reqRaw(baseUrl, 'POST', '/odata/v4/auth/updateProfilePic', JSON.stringify({
            userId: consUserId,
            fileName: 'evil.png',
            mimeType: 'image/png',
            content: HTML_PAYLOAD.toString('base64')
        }), { 'Content-Type': 'application/json', Authorization: `Bearer ${consToken}` });
        assert.strictEqual(spoofRes.status, 400, `Expected 400 for spoofed PNG magic bytes, got ${spoofRes.status}`);

        const okRes = await reqRaw(baseUrl, 'POST', '/odata/v4/auth/updateProfilePic', JSON.stringify({
            userId: consUserId,
            fileName: 'avatar.png',
            mimeType: 'image/png',
            content: VALID_PNG.toString('base64')
        }), { 'Content-Type': 'application/json', Authorization: `Bearer ${consToken}` });
        assert.strictEqual(okRes.status, 200);
    });

    it('S1: rejects text/html and spoofed PUT /content when Attachments row created without mimeType/fileName', async () => {
        const createRes = await reqRaw(baseUrl, 'POST', '/odata/v4/collaboration/Attachments', JSON.stringify({
            refType: 'BusinessPartner',
            refId: custBpId
        }), { 'Content-Type': 'application/json', Authorization: `Bearer ${custToken}` });
        assert.strictEqual(createRes.status, 201);
        const attId = createRes.data.ID;

        const putHtml = await reqRaw(baseUrl, 'PUT', `/odata/v4/collaboration/Attachments(${attId})/content`, HTML_PAYLOAD, {
            'Content-Type': 'text/html',
            Slug: 'evil.html',
            Authorization: `Bearer ${custToken}`
        });
        assert.strictEqual(putHtml.status, 400, `Expected 400 for PUT text/html, got ${putHtml.status}`);

        const putSpoof = await reqRaw(baseUrl, 'PUT', `/odata/v4/collaboration/Attachments(${attId})/content`, HTML_PAYLOAD, {
            'Content-Type': 'application/pdf',
            Slug: 'fake.pdf',
            Authorization: `Bearer ${custToken}`
        });
        assert.strictEqual(putSpoof.status, 400, `Expected 400 for spoofed PDF bytes, got ${putSpoof.status}`);

        const putPdf = await reqRaw(baseUrl, 'PUT', `/odata/v4/collaboration/Attachments(${attId})/content`, VALID_PDF, {
            'Content-Type': 'application/pdf',
            Slug: 'contract.pdf',
            Authorization: `Bearer ${custToken}`
        });
        assert.ok([200, 204].includes(putPdf.status), `Expected 200/204 for valid PDF, got ${putPdf.status}`);

        const getPdf = await reqRaw(baseUrl, 'GET', `/odata/v4/collaboration/Attachments(${attId})/content`, undefined, {
            Authorization: `Bearer ${custToken}`
        });
        assert.strictEqual(getPdf.status, 200);
        assert.strictEqual(getPdf.headers.get('x-content-type-options'), 'nosniff');
        const disp = getPdf.headers.get('content-disposition') || '';
        assert.ok(disp.toLowerCase().startsWith('attachment'), `Expected Content-Disposition: attachment for PDF, got '${disp}'`);
    });

    it('S1: enforces Attachments scoping across roles (vendor Partner cannot upload to customer Partner)', async () => {
        const vendTry = await reqRaw(baseUrl, 'POST', '/odata/v4/collaboration/Attachments', JSON.stringify({
            refType: 'BusinessPartner',
            refId: custBpId
        }), { 'Content-Type': 'application/json', Authorization: `Bearer ${vendToken}` });
        assert.strictEqual(vendTry.status, 403);

        const adminCreate = await reqRaw(baseUrl, 'POST', '/odata/v4/collaboration/Attachments', JSON.stringify({
            refType: 'BusinessPartner',
            refId: vendBpId,
            fileName: 'ok.png',
            mimeType: 'image/png'
        }), { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` });
        assert.strictEqual(adminCreate.status, 201);
    });

    it('S2: blocks streamed PUT /content larger than 10 MB', async () => {
        const createRes = await reqRaw(baseUrl, 'POST', '/odata/v4/collaboration/Attachments', JSON.stringify({
            refType: 'Consultant',
            refId: consId,
            fileName: 'huge.pdf',
            mimeType: 'application/pdf'
        }), { 'Content-Type': 'application/json', Authorization: `Bearer ${consToken}` });
        assert.strictEqual(createRes.status, 201);
        const attId = createRes.data.ID;

        const twelveMb = Buffer.alloc(12 * 1024 * 1024, 0x41);
        VALID_PDF.copy(twelveMb, 0);

        const putHuge = await reqRaw(baseUrl, 'PUT', `/odata/v4/collaboration/Attachments(${attId})/content`, twelveMb, {
            'Content-Type': 'application/pdf',
            Slug: 'huge.pdf',
            Authorization: `Bearer ${consToken}`
        });
        assert.strictEqual(putHuge.status, 413, `Expected 413 for 12 MB stream PUT, got ${putHuge.status}`);
    });
});
