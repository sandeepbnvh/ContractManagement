const cds = require('@sap/cds');
const crypto = require('crypto');

const JWT_SECRET = 'super-secret-contract-mgmt-key-2026';

function generateJWT(payload) {
    const header = { alg: "HS256", typ: "JWT" };
    const base64UrlEncode = (obj) => {
        return Buffer.from(JSON.stringify(obj)).toString('base64url');
    };
    const encodedHeader = base64UrlEncode(header);
    const encodedPayload = base64UrlEncode(payload);
    const signatureInput = `${encodedHeader}.${encodedPayload}`;
    const signature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(signatureInput)
        .digest('base64url');
    return `${signatureInput}.${signature}`;
}

function verifyJWT(token) {
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return null;
        const [encodedHeader, encodedPayload, signature] = parts;
        const signatureInput = `${encodedHeader}.${encodedPayload}`;
        const expectedSignature = crypto
            .createHmac('sha256', JWT_SECRET)
            .update(signatureInput)
            .digest('base64url');
        if (signature !== expectedSignature) return null;
        const payloadStr = Buffer.from(encodedPayload, 'base64url').toString('utf8');
        return JSON.parse(payloadStr);
    } catch (e) {
        return null;
    }
}

function registerAuthMiddleware(srv) {
    srv.before('*', async (req) => {
        const authHeader = req.req && req.req.headers && req.req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.substring(7);
            const decoded = verifyJWT(token);
            if (decoded) {
                req.user = new cds.User({
                    id: decoded.username,
                    roles: [decoded.userType]
                });
            } else {
                return req.error(401, 'Invalid session token.');
            }
        }
    });
}

module.exports = {
    JWT_SECRET,
    generateJWT,
    verifyJWT,
    registerAuthMiddleware
};
