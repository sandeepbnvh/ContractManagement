'use strict';

// Load local .env BEFORE requiring @sap/cds so CAP picks up CDS_REQUIRES_* variables
try {
    if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile();
    }
} catch {
    // No .env file present
}

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const cds = require('@sap/cds');

// Support custom PostgreSQL CA certificate via PG_SSL_CA_PATH or PG_SSL_CA while keeping rejectUnauthorized: true
if (cds.env?.requires?.db?.credentials?.ssl && (process.env.PG_SSL_CA_PATH || process.env.PG_SSL_CA)) {
    const sslCa = process.env.PG_SSL_CA_PATH
        ? fs.readFileSync(process.env.PG_SSL_CA_PATH, 'utf8')
        : process.env.PG_SSL_CA;
    if (sslCa) {
        cds.env.requires.db.credentials.ssl.ca = sslCa;
    }
}
const { logError, logInfo } = require('./handlers/logger');
const { startDailyScheduler } = require('./handlers/daily-jobs');
const { isUniqueConstraintError, isForeignKeyError } = require('./lib/errors');
const customAuth = require('./custom-auth');
const { registerAiStreamRoute } = require('./handlers/ai-assistant-handler');

const helmetMiddleware = helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://sapui5.hana.ondemand.com"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://sapui5.hana.ondemand.com"],
            imgSrc: ["'self'", "data:", "blob:", "https://sapui5.hana.ondemand.com"],
            fontSrc: ["'self'", "data:", "https://sapui5.hana.ondemand.com"],
            connectSrc: ["'self'", "https://sapui5.hana.ondemand.com"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            baseUri: ["'self'"]
        }
    },
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false
});
const cookieMiddleware = cookieParser();
const mediaAndSecurityMiddleware = (req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Force nosniff and Content-Disposition: attachment for non-image media downloads
    if (req.method === 'GET' && /\/(Attachments|Users)\([^)]+\)\/(content|profilePic)/i.test(req.path)) {
        const origSetHeader = res.setHeader.bind(res);
        const origWriteHead = res.writeHead.bind(res);
        res.writeHead = function (statusCode, ...args) {
            origSetHeader('X-Content-Type-Options', 'nosniff');
            const headersArg = args.find(a => a && typeof a === 'object');
            const rawCt = (headersArg && (headersArg['Content-Type'] || headersArg['content-type']))
                || res.getHeader('Content-Type')
                || '';
            const ct = String(rawCt).split(';')[0].trim().toLowerCase();
            if (ct && !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(ct)) {
                const hasDisp = (headersArg && (headersArg['Content-Disposition'] || headersArg['content-disposition']))
                    || res.getHeader('Content-Disposition');
                if (!hasDisp) {
                    origSetHeader('Content-Disposition', 'attachment');
                }
            }
            return origWriteHead(statusCode, ...args);
        };
    }
    next();
};

const CSRF_EXEMPT_PATHS = new Set([
    '/odata/v4/auth/login',
    '/odata/v4/auth/acceptInvite',
    '/odata/v4/auth/forgotPassword',
    '/odata/v4/auth/resetPasswordWithToken',
    '/odata/v2/auth/login',
    '/odata/v2/auth/acceptInvite',
    '/odata/v2/auth/forgotPassword',
    '/odata/v2/auth/resetPasswordWithToken'
]);

const csrfProtectionMiddleware = (req, res, next) => {
    const method = req.method.toUpperCase();
    // Support SAPUI5 ODataModel V2 X-CSRF-Token: Fetch
    if (method === 'GET' || method === 'HEAD') {
        if (String(req.headers['x-csrf-token'] || '').toLowerCase() === 'fetch') {
            let token = req.cookies?.['XSRF-TOKEN'];
            if (!token) {
                token = crypto.randomBytes(24).toString('hex');
                const isSecure = process.env.NODE_ENV === 'production'
                    || Boolean(req.secure)
                    || req.headers['x-forwarded-proto'] === 'https';
                res.cookie('XSRF-TOKEN', token, {
                    httpOnly: false,
                    secure: isSecure,
                    sameSite: 'lax',
                    path: '/',
                    maxAge: 24 * 60 * 60 * 1000
                });
            }
            res.setHeader('X-CSRF-Token', token);
        }
        return next();
    }

    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        return next();
    }
    if (CSRF_EXEMPT_PATHS.has(req.path)) {
        return next();
    }

    // Require double-submit CSRF token whenever auth comes from the jwt_token cookie (without Bearer)
    const hasBearer = String(req.headers.authorization || '').startsWith('Bearer ');
    const hasAuthCookie = Boolean(req.cookies?.jwt_token);
    if (hasAuthCookie && !hasBearer) {
        const cookieToken = String(req.cookies?.['XSRF-TOKEN'] || '');
        const headerToken = String(req.headers['x-csrf-token'] || req.headers['x-xsrf-token'] || '');
        const a = Buffer.from(cookieToken);
        const b = Buffer.from(headerToken);
        if (!cookieToken || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            return res.status(403).json({
                error: { code: '403', message: 'Invalid or missing CSRF token.' }
            });
        }
    }
    return next();
};

if (cds.middlewares && Array.isArray(cds.middlewares.before)) {
    cds.middlewares.before.unshift(helmetMiddleware, cookieMiddleware, csrfProtectionMiddleware, mediaAndSecurityMiddleware);
}

// Serve Contract Management UI statically at / (minified dist/ in production if built,
// otherwise webapp/).
cds.on('bootstrap', (app) => {
    // Only trust X-Forwarded-For when explicitly behind a known proxy hop count / CIDR list.
    // Set TRUST_PROXY=1 on platforms like Render, Heroku, or a single reverse proxy.
    const rawTrustProxy = process.env.TRUST_PROXY;
    let trustProxy = false;
    if (rawTrustProxy && rawTrustProxy !== 'false' && rawTrustProxy !== '0') {
        const asNum = Number(rawTrustProxy);
        if (!Number.isNaN(asNum) && asNum > 0) {
            trustProxy = asNum;
        } else if (rawTrustProxy === 'true') {
            trustProxy = 1;
        } else {
            trustProxy = rawTrustProxy.includes(',')
                ? rawTrustProxy.split(',').map(s => s.trim()).filter(Boolean)
                : rawTrustProxy.trim();
        }
    }
    app.set('trust proxy', trustProxy);

    // Baseline HTTP security headers via helmet + cookie parsing + structured request logging
    app.use((req, res, next) => {
        const reqId = req.headers['x-request-id'] || crypto.randomUUID();
        res.setHeader('X-Request-Id', reqId);
        const start = Date.now();
        res.on('finish', () => {
            if (process.env.NODE_ENV === 'test') return;
            if (req.path.startsWith('/contractmanagementui/resources/')) return;
            logInfo('http.request', {
                requestId: reqId,
                method: req.method,
                path: req.path,
                status: res.statusCode,
                durationMs: Date.now() - start
            });
        });
        next();
    });
    app.use(helmetMiddleware);
    app.use(cookieMiddleware);
    app.use(csrfProtectionMiddleware);
    app.use(mediaAndSecurityMiddleware);

    const uiDist = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'dist');
    const uiSrc = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'webapp');
    const uiDir = (process.env.NODE_ENV === 'production' && fs.existsSync(uiDist)) ? uiDist : uiSrc;
    app.get('/healthz', async (_req, res) => {
        try {
            if (!cds.db) return res.status(503).json({ status: 'error', db: 'unavailable' });
            await cds.db.run('SELECT 1');
            return res.status(200).json({ status: 'ok', db: 'ok', uptime: Math.floor(process.uptime()) });
        } catch {
            return res.status(503).json({ status: 'error', db: 'down' });
        }
    });

    registerAiStreamRoute(app, customAuth);
    app.use('/', express.static(uiDir));
});

cds.on('error', (err, req) => {
    if (err && !err.status && !err.statusCode) {
        if (isUniqueConstraintError(err)) {
            err.status = 409;
            err.code = '409';
            err.message = 'A record with the same unique key already exists.';
        } else if (isForeignKeyError(err)) {
            err.status = 400;
            err.code = '400';
            err.message = 'Invalid reference: related record does not exist or is in use.';
        }
    }

    logError(req?.event || 'cds.error', err, {
        path: req?.path,
        method: req?.method,
        user: req?.user?.id
    });

    const status = err?.status || err?.statusCode || 500;
    if (process.env.NODE_ENV === 'production' && status >= 500 && err) {
        err.message = 'An unexpected server error occurred. Please contact support.';
    }
});

let dailyTask = null;
cds.on('served', () => {
    dailyTask = startDailyScheduler();
});
cds.on('shutdown', () => {
    if (dailyTask && typeof dailyTask.stop === 'function') {
        dailyTask.stop();
        dailyTask = null;
    }
});

module.exports = cds.server;
