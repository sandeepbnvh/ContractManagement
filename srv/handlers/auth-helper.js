const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const cds = require('@sap/cds');
const { RateLimiterMemory } = require('rate-limiter-flexible');

const MIN_JWT_SECRET_LENGTH = 32;

function getJwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
        throw new Error(`JWT_SECRET environment variable must be set and at least ${MIN_JWT_SECRET_LENGTH} characters long.`);
    }
    return secret;
}

/**
 * Hashes a plaintext password using a random 16-byte salt and Node's crypto.scryptSync.
 */
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derivedKey = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${derivedKey}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash using timing-safe comparison.
 */
function verifyPassword(password, storedHash) {
    if (!password || !storedHash || !storedHash.startsWith('scrypt$')) {
        return false;
    }
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;

    const [, salt, keyHex] = parts;
    const keyBuffer = Buffer.from(keyHex, 'hex');
    const derivedBuffer = crypto.scryptSync(password, salt, 64);
    if (keyBuffer.length !== derivedBuffer.length) return false;

    return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

const _revokedJtis = new Map();

function revokeJwtId(jti, expSec) {
    if (!jti) return;
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = Number.isFinite(expSec) ? expSec : nowSec + 86400;
    _revokedJtis.set(jti, expiresAt);
    if (_revokedJtis.size > 1000) {
        for (const [k, v] of _revokedJtis.entries()) {
            if (v < nowSec) _revokedJtis.delete(k);
        }
    }
}

function isJwtIdRevoked(jti) {
    if (!jti) return false;
    const exp = _revokedJtis.get(jti);
    if (!exp) return false;
    if (exp < Math.floor(Date.now() / 1000)) {
        _revokedJtis.delete(jti);
        return false;
    }
    return true;
}

/**
 * Generates an HS256-signed JWT using jsonwebtoken.
 */
function generateJWT(payload, expiresInSeconds = 86400) {
    return jwt.sign({ ...payload, jti: crypto.randomUUID(), iatMs: Date.now() }, getJwtSecret(), {
        algorithm: 'HS256',
        expiresIn: expiresInSeconds
    });
}

/**
 * Enforces a strong password policy: >= 10 chars, uppercase, lowercase, digit, special char.
 * Returns { valid: true } or { valid: false, reason: string }.
 */
function validatePasswordPolicy(password) {
    if (typeof password !== 'string' || password.length < 10) {
        return { valid: false, reason: 'Password must be at least 10 characters long.' };
    }
    if (!/[A-Z]/.test(password)) {
        return { valid: false, reason: 'Password must contain at least one uppercase letter.' };
    }
    if (!/[a-z]/.test(password)) {
        return { valid: false, reason: 'Password must contain at least one lowercase letter.' };
    }
    if (!/[0-9]/.test(password)) {
        return { valid: false, reason: 'Password must contain at least one digit.' };
    }
    if (!/[^A-Za-z0-9]/.test(password)) {
        return { valid: false, reason: 'Password must contain at least one special character.' };
    }
    return { valid: true };
}

// Shared DB-backed sliding-window rate limiters (with in-memory fallback when DB is not deployed)
const _limiters = new Map();

function getLimiter(bucket, maxAttempts, windowMs = 15 * 60 * 1000) {
    const durationSec = Math.max(1, Math.ceil(windowMs / 1000));
    const cacheKey = `${bucket}:${maxAttempts}:${durationSec}`;
    let limiter = _limiters.get(cacheKey);
    if (!limiter) {
        limiter = new RateLimiterMemory({
            keyPrefix: bucket,
            points: maxAttempts,
            duration: durationSec
        });
        _limiters.set(cacheKey, limiter);
    }
    return limiter;
}

function getRateLimitEntity() {
    if (!cds.db) return null;
    const url = cds.db.options?.credentials?.url || cds.env.requires?.db?.credentials?.url;
    if (cds.db.kind === 'sqlite' && (!url || url === ':memory:')) {
        return null;
    }
    const entities = cds.entities('contractmanagement');
    return (entities && entities.RateLimitBuckets) || null;
}

async function consumeDbRateLimit(RateLimitBuckets, bucketId, maxAttempts, windowMs, increment = true) {
    return cds.db.tx(async (tx) => {
        const now = Date.now();
        const expiresIso = new Date(now + windowMs).toISOString();

        const existing = await tx.run(SELECT.one.from(RateLimitBuckets).where({ id: bucketId }));
        if (!existing || new Date(existing.expiresAt).getTime() <= now) {
            if (!increment) return { limited: false, points: 0 };
            await tx.run(DELETE.from(RateLimitBuckets).where({ id: bucketId }));
            try {
                await tx.run(INSERT.into(RateLimitBuckets).entries({
                    id: bucketId,
                    points: 1,
                    expiresAt: expiresIso
                }));
                return { limited: maxAttempts < 1, points: 1 };
            } catch {
                const raceRow = await tx.run(SELECT.one.from(RateLimitBuckets).where({ id: bucketId }));
                const pts = Number(raceRow?.points || 1);
                return { limited: pts > maxAttempts, points: pts };
            }
        }

        const currentPoints = Number(existing.points || 0);
        if (!increment) {
            return { limited: currentPoints >= maxAttempts, points: currentPoints };
        }
        if (currentPoints >= maxAttempts) {
            return { limited: true, points: currentPoints };
        }

        const nextPoints = currentPoints + 1;
        await tx.run(
            UPDATE(RateLimitBuckets)
                .set({ points: nextPoints })
                .where({ id: bucketId, points: currentPoints })
        );
        return { limited: false, points: nextPoints };
    });
}

async function checkAuthRateLimit(bucket, key, maxAttempts, windowMs = 15 * 60 * 1000) {
    const RateLimitBuckets = getRateLimitEntity();
    if (RateLimitBuckets) {
        try {
            const res = await consumeDbRateLimit(RateLimitBuckets, `${bucket}:${key || 'unknown'}`, maxAttempts, windowMs, true);
            return !res.limited;
        } catch (err) {
            if (!/no such table|does not exist/i.test(err?.message || '')) throw err;
        }
    }
    const limiter = getLimiter(bucket, maxAttempts, windowMs);
    try {
        await limiter.consume(key || 'unknown', 1);
        return true;
    } catch {
        return false;
    }
}

async function isAuthRateLimited(bucket, key, maxAttempts, windowMs = 15 * 60 * 1000) {
    const RateLimitBuckets = getRateLimitEntity();
    if (RateLimitBuckets) {
        try {
            const res = await consumeDbRateLimit(RateLimitBuckets, `${bucket}:${key || 'unknown'}`, maxAttempts, windowMs, false);
            return res.limited;
        } catch (err) {
            if (!/no such table|does not exist/i.test(err?.message || '')) throw err;
        }
    }
    const limiter = getLimiter(bucket, maxAttempts, windowMs);
    const res = await limiter.get(key || 'unknown');
    return Boolean(res && res.consumedPoints >= maxAttempts);
}

async function recordAuthRateLimitFailure(bucket, key, windowMs = 15 * 60 * 1000, maxAttempts = 10) {
    const RateLimitBuckets = getRateLimitEntity();
    if (RateLimitBuckets) {
        try {
            await consumeDbRateLimit(RateLimitBuckets, `${bucket}:${key || 'unknown'}`, maxAttempts, windowMs, true);
            return;
        } catch (err) {
            if (!/no such table|does not exist/i.test(err?.message || '')) throw err;
        }
    }
    const limiter = getLimiter(bucket, maxAttempts, windowMs);
    try {
        await limiter.consume(key || 'unknown', 1);
    } catch {
        // Already at limit
    }
}

async function clearAuthRateLimit(bucket, key, windowMs = 15 * 60 * 1000, maxAttempts = 10) {
    const RateLimitBuckets = getRateLimitEntity();
    if (RateLimitBuckets) {
        try {
            await cds.db.tx((tx) => tx.run(DELETE.from(RateLimitBuckets).where({ id: `${bucket}:${key || 'unknown'}` })));
            return;
        } catch (err) {
            if (!/no such table|does not exist/i.test(err?.message || '')) throw err;
        }
    }
    const limiter = getLimiter(bucket, maxAttempts, windowMs);
    await limiter.delete(key || 'unknown');
}

module.exports = {
    getJwtSecret,
    hashPassword,
    verifyPassword,
    generateJWT,
    revokeJwtId,
    isJwtIdRevoked,
    validatePasswordPolicy,
    checkAuthRateLimit,
    isAuthRateLimited,
    recordAuthRateLimitFailure,
    clearAuthRateLimit
};
