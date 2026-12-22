const crypto = require('crypto');

const DEV_FALLBACK_SECRET = 'dev-only-contract-mgmt-jwt-secret-change-in-prod';

function getJwtSecret() {
    if (process.env.JWT_SECRET) {
        return process.env.JWT_SECRET;
    }
    if (process.env.NODE_ENV === 'production') {
        throw new Error('JWT_SECRET environment variable must be set in production.');
    }
    return DEV_FALLBACK_SECRET;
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

module.exports = {
    getJwtSecret,
    hashPassword,
    verifyPassword,
    generateJWT
};
