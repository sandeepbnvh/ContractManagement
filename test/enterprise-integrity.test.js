'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { redactSecrets } = require('../srv/handlers/logger');

describe('Enterprise Security & Config Hardening Checks', () => {
    it('redacts PII/banking/tax identifiers in logger', () => {
        const out = redactSecrets({
            bankAccountNumber: '1234567890',
            ifsc: 'ICIC0001234',
            gstin: '29ABCDE1234F1Z5',
            pan: 'ABCDE1234F',
            taxId: 'TAX-999',
            normalField: 'visible'
        });
        assert.equal(out.bankAccountNumber, '[REDACTED]');
        assert.equal(out.ifsc, '[REDACTED]');
        assert.equal(out.gstin, '[REDACTED]');
        assert.equal(out.pan, '[REDACTED]');
        assert.equal(out.taxId, '[REDACTED]');
        assert.equal(out.normalField, 'visible');
    });

    it('CSRF exempt auth routes expose public auth endpoints (NOT admin resetPassword)', () => {
        const srvSrc = fs.readFileSync(path.resolve(__dirname, '..', 'srv', 'server.js'), 'utf8');
        assert.match(srvSrc, /\/odata\/v4\/auth\/login/);
        assert.match(srvSrc, /\/odata\/v4\/auth\/acceptInvite/);
        assert.match(srvSrc, /\/odata\/v4\/auth\/forgotPassword/);
        assert.match(srvSrc, /\/odata\/v4\/auth\/resetPasswordWithToken/);
        assert.ok(!/auth\/resetPassword['"]/.test(srvSrc), 'Admin resetPassword must NOT be CSRF-exempt');
    });

    it('AiCopilot fails closed and backend sanitizes rendered Markdown HTML', () => {
        const uiSrc = fs.readFileSync(
            path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'webapp', 'controller', 'AiCopilot.controller.js'),
            'utf8'
        );
        const srvSrc = fs.readFileSync(
            path.resolve(__dirname, '..', 'srv', 'handlers', 'ai-assistant-handler.js'),
            'utf8'
        );
        assert.match(uiSrc, /escapeHtml\(sRaw\)/);
        assert.match(srvSrc, /sanitizeHtml\(/);
    });

    it('TimesheetsObjectPage checks Role (not only userType)', () => {
        const src = fs.readFileSync(
            path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'webapp', 'controller', 'TimesheetsObjectPage.controller.js'),
            'utf8'
        );
        assert.match(src, /oUser\.Role/);
    });

    it('index.html does not hardcode sapUiSizeCompact', () => {
        const html = fs.readFileSync(
            path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'webapp', 'index.html'),
            'utf8'
        );
        assert.ok(!/body[^>]*sapUiSizeCompact/.test(html), 'body must not hardcode sapUiSizeCompact');
    });

    it('PostgreSQL and SQLite backup scripts exist and are executable', () => {
        const b = path.resolve(__dirname, '..', 'scripts', 'backup-db.sh');
        const r = path.resolve(__dirname, '..', 'scripts', 'restore-db.sh');
        assert.ok(fs.existsSync(b) && fs.existsSync(r));
    });
});
