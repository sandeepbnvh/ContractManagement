const crypto = require('crypto');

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

/**
 * Generates an HS256-signed JWT with iat and exp claims.
 */
function generateJWT(payload, expiresInSeconds = 86400) {
    const now = Math.floor(Date.now() / 1000);
    const fullPayload = {
        ...payload,
        iat: now,
        exp: now + expiresInSeconds
    };

    const header = { alg: 'HS256', typ: 'JWT' };
    const base64UrlEncode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const encodedHeader = base64UrlEncode(header);
    const encodedPayload = base64UrlEncode(fullPayload);
    const signatureInput = `${encodedHeader}.${encodedPayload}`;
    const signature = crypto
        .createHmac('sha256', getJwtSecret())
        .update(signatureInput)
        .digest('base64url');

    return `${signatureInput}.${signature}`;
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

// Simple in-memory sliding-window rate limiter keyed by bucket + identifier
const _rateBuckets = new Map();

function checkAuthRateLimit(bucket, key, maxAttempts, windowMs = 15 * 60 * 1000) {
    const now = Date.now();
    const fullKey = `${bucket}:${key || 'unknown'}`;
    const timestamps = (_rateBuckets.get(fullKey) || []).filter(ts => now - ts < windowMs);
    if (timestamps.length >= maxAttempts) {
        _rateBuckets.set(fullKey, timestamps);
        return false;
    }
    timestamps.push(now);
    _rateBuckets.set(fullKey, timestamps);
    return true;
}

function isAuthRateLimited(bucket, key, maxAttempts, windowMs = 15 * 60 * 1000) {
    const now = Date.now();
    const fullKey = `${bucket}:${key || 'unknown'}`;
    const timestamps = (_rateBuckets.get(fullKey) || []).filter(ts => now - ts < windowMs);
    _rateBuckets.set(fullKey, timestamps);
    return timestamps.length >= maxAttempts;
}

function recordAuthRateLimitFailure(bucket, key, windowMs = 15 * 60 * 1000) {
    const now = Date.now();
    const fullKey = `${bucket}:${key || 'unknown'}`;
    const timestamps = (_rateBuckets.get(fullKey) || []).filter(ts => now - ts < windowMs);
    timestamps.push(now);
    _rateBuckets.set(fullKey, timestamps);
}

function clearAuthRateLimit(bucket, key) {
    _rateBuckets.delete(`${bucket}:${key || 'unknown'}`);
}

module.exports = {
    getJwtSecret,
    hashPassword,
    verifyPassword,
    generateJWT,
    validatePasswordPolicy,
    checkAuthRateLimit,
    isAuthRateLimited,
    recordAuthRateLimitFailure,
    clearAuthRateLimit
};
