const { describe, it } = require('node:test');
const assert = require('node:assert');

describe('Task 23: Error logging redacts passwords, tokens, and secrets', () => {
    it('redacts sensitive fields, Authorization headers, JWTs, and scrypt hashes', () => {
        const { redactSecrets, formatErrorLog } = require('../srv/handlers/logger');

        const input = {
            username: 'alice',
            password: 'SuperSecretPassword!1',
            newPassword: 'AnotherPassword!2',
            inviteToken: 'raw-invite-token-xyz',
            resetTokenHash: 'abcdef123456',
            headers: {
                authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyIjoiYWxpY2UifQ.sig',
                cookie: 'jwt_token=eyJhbGciOiJIUzI1NiJ9.payload.sig'
            },
            note: 'Hash was scrypt$salt123$deadbeef'
        };

        const cleaned = redactSecrets(input);
        const serialized = JSON.stringify(cleaned);
        assert.ok(!serialized.includes('SuperSecretPassword!1'), 'Must redact password');
        assert.ok(!serialized.includes('AnotherPassword!2'), 'Must redact newPassword');
        assert.ok(!serialized.includes('raw-invite-token-xyz'), 'Must redact inviteToken');
        assert.ok(!serialized.includes('abcdef123456'), 'Must redact resetTokenHash');
        assert.ok(!serialized.includes('eyJhbGciOiJIUzI1NiI'), 'Must redact JWT');
        assert.ok(!serialized.includes('deadbeef'), 'Must redact scrypt hash');
        assert.strictEqual(cleaned.username, 'alice', 'Must preserve non-sensitive fields');

        const entry = formatErrorLog('auth.login', new Error('Failed with password=leakme'), input);
        assert.ok(!entry.includes('leakme') && !entry.includes('SuperSecretPassword!1'));
    });
});
