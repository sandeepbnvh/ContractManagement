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
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const cds = require('@sap/cds');
const { logError } = require('./handlers/logger');
const { startDailyScheduler } = require('./handlers/daily-jobs');
const { isUniqueConstraintError, isForeignKeyError } = require('./lib/errors');
const customAuth = require('./custom-auth');
const { registerAiStreamRoute } = require('./handlers/ai-assistant-handler');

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

    // Baseline HTTP security headers via helmet + cookie parsing
    app.use(helmet({
        contentSecurityPolicy: false,
        frameguard: { action: 'deny' },
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false
    }));
    app.use(cookieParser());
    app.use((_req, res, next) => {
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
        next();
    });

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
    const uiThirdParty = path.join(uiDist, 'thirdparty');
    if (fs.existsSync(uiThirdParty)) {
        app.use('/thirdparty', express.static(uiThirdParty));
        app.use('/contractmanagementui/thirdparty', express.static(uiThirdParty));
    }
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
