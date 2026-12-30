'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';

test('Phase 3 O4: shared DB rate limits survive restarts & daily job uses distributed DB lock', async (t) => {
    process.chdir(path.resolve(__dirname, '..'));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-o4-'));
    const dbFile = path.join(tmpDir, 'o4.sqlite');
    cds.env.requires.db = { kind: 'sqlite', credentials: { url: dbFile } };
    require('../srv/server');
    const server = await cds.server({ port: 0 });
    await cds.deploy(['db', 'srv']).to(cds.db);

    try {
        await t.test('login rate limit state persists in DB across in-memory cache clears', async () => {
            const {
                recordAuthRateLimitFailure,
                isAuthRateLimited,
                clearAuthRateLimit
            } = require('../srv/handlers/auth-helper');

            const bucket = 'login-o4-test';
            const key = '10.0.0.99:user@test';
            await clearAuthRateLimit(bucket, key, 60_000, 3);
            assert.equal(await isAuthRateLimited(bucket, key, 3, 60_000), false);

            await recordAuthRateLimitFailure(bucket, key, 60_000, 3);
            await recordAuthRateLimitFailure(bucket, key, 60_000, 3);
            await recordAuthRateLimitFailure(bucket, key, 60_000, 3);
            assert.equal(await isAuthRateLimited(bucket, key, 3, 60_000), true);

            // Verify persisted in DB table RateLimitBuckets
            const { RateLimitBuckets } = cds.entities('contractmanagement');
            assert.ok(RateLimitBuckets, 'RateLimitBuckets entity must exist');
            const row = await SELECT.one.from(RateLimitBuckets).where({ id: `${bucket}:${key}` });
            assert.ok(row && row.points >= 3, 'Rate limit points must be stored in DB');

            await clearAuthRateLimit(bucket, key, 60_000, 3);
            assert.equal(await isAuthRateLimited(bucket, key, 3, 60_000), false);
        });

        await t.test('runDailyMaintenance acquires DB lock and skips duplicate run on same business date', async () => {
            const { runDailyMaintenance } = require('../srv/handlers/daily-jobs');
            const first = await runDailyMaintenance({ timeZone: 'UTC', emailSender: async () => {} });
            assert.equal(Boolean(first.skipped), false);

            const second = await runDailyMaintenance({ timeZone: 'UTC', emailSender: async () => {} });
            assert.equal(second.skipped, true, 'Second run on same business date must be skipped via shared DB lock');
        });
    } finally {
        if (server && server.close) server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
