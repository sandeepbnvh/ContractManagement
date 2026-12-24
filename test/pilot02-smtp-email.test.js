const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert');
const { sendEmail, getOutbox, clearOutbox } = require('../srv/handlers/email-helper');

describe('Pilot Task 2: nodemailer SMTP, TLS enforcement, production fail-fast, no token logs', () => {
    const origEnv = { ...process.env };

    afterEach(() => {
        for (const k of ['NODE_ENV', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'APP_URL']) {
            if (origEnv[k] === undefined) delete process.env[k];
            else process.env[k] = origEnv[k];
        }
        clearOutbox();
    });

    it('uses in-memory outbox in development/test when SMTP_HOST is unset', async () => {
        process.env.NODE_ENV = 'test';
        delete process.env.SMTP_HOST;
        const res = await sendEmail({ to: 'u@example.com', subject: 'Hi', text: 'Body', template: 'test' });
        assert.strictEqual(res.mode, 'outbox');
        assert.strictEqual(getOutbox().length, 1);
    });

    it('fails clearly in production when SMTP configuration is missing', async () => {
        process.env.NODE_ENV = 'production';
        delete process.env.SMTP_HOST;
        delete process.env.SMTP_USER;
        delete process.env.SMTP_PASS;
        delete process.env.MAIL_FROM;
        await assert.rejects(
            () => sendEmail({ to: 'u@example.com', subject: 'Prod', text: 'Body', template: 'test' }),
            /SMTP_HOST|SMTP configuration/i
        );
    });
});
