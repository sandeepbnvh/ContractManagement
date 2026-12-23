const { describe, it } = require('node:test');
const assert = require('node:assert');
const { getJwtSecret } = require('../srv/handlers/auth-helper');

describe('Phase 1.4: JWT_SECRET enforcement (no fallback)', () => {
    it('throws when JWT_SECRET is missing even outside production', () => {
        const origSecret = process.env.JWT_SECRET;
        const origEnv = process.env.NODE_ENV;
        try {
            delete process.env.JWT_SECRET;
            process.env.NODE_ENV = 'development';
            assert.throws(() => getJwtSecret(), /JWT_SECRET/);
        } finally {
            if (origSecret !== undefined) process.env.JWT_SECRET = origSecret;
            else delete process.env.JWT_SECRET;
            if (origEnv !== undefined) process.env.NODE_ENV = origEnv;
            else delete process.env.NODE_ENV;
        }
    });

    it('throws when JWT_SECRET is too short (< 32 chars)', () => {
        const origSecret = process.env.JWT_SECRET;
        try {
            process.env.JWT_SECRET = 'too-short-secret';
            assert.throws(() => getJwtSecret(), /32/);
        } finally {
            if (origSecret !== undefined) process.env.JWT_SECRET = origSecret;
            else delete process.env.JWT_SECRET;
        }
    });

    it('returns JWT_SECRET when strong (>= 32 chars)', () => {
        const origSecret = process.env.JWT_SECRET;
        const strong = 'a'.repeat(48);
        try {
            process.env.JWT_SECRET = strong;
            assert.strictEqual(getJwtSecret(), strong);
        } finally {
            if (origSecret !== undefined) process.env.JWT_SECRET = origSecret;
            else delete process.env.JWT_SECRET;
        }
    });
});
