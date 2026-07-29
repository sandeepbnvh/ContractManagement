const cds = require('@sap/cds');
const crypto = require('crypto');

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-contract-mgmt-key-2026';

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

/**
 * Middleware that runs before every request.
 * Extracts the Bearer JWT or Basic auth, maps db roles ('ADMIN', 'CONSULTANT', 'PARTNER')
 * to CAP security roles ('Admin', 'Consultant', 'Partner'), and populates attributes.
 */
function registerAuthMiddleware(srv) {
    srv.before('*', async (req) => {
        const authHeader = req.req && req.req.headers && req.req.headers.authorization;
        let username = null;

        console.log('--- Auth Middleware ---');
        console.log('authHeader:', authHeader);
        console.log('req.user:', req.user ? { id: req.user.id, roles: req.user.roles } : 'undefined');

        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.substring(7);
            const decoded = verifyJWT(token);
            if (decoded) {
                username = decoded.username;
            } else {
                return req.error(401, 'Invalid or expired session token.');
            }
        } else if (authHeader && authHeader.startsWith('Basic ')) {
            try {
                const creds = Buffer.from(authHeader.substring(6), 'base64').toString('ascii').split(':');
                username = creds[0];
            } catch (e) {
                // Ignore decoding errors
            }
        } else if (req.user && req.user.id) {
            username = req.user.id;
        }

        if (username) {
            const { Users } = srv.entities;
            const user = await SELECT.one.from(Users).where({ username });

            if (user) {
                let mappedRole = user.userType_code;
                if (user.userType_code === 'ADMIN') mappedRole = 'Admin';
                else if (user.userType_code === 'CONSULTANT') mappedRole = 'Consultant';
                else if (user.userType_code === 'PARTNER') mappedRole = 'Partner';

                req.user = new cds.User({
                    id: user.username,
                    roles: [mappedRole, 'authenticated-user'],
                    attr: {
                        consultantId: user.consultant_ID || null,
                        businessPartnerId: user.businessPartner_ID || null
                    }
                });
            } else {
                return req.error(401, 'Unauthorized: User account has been deleted or does not exist.');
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
