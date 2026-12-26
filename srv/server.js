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
const cds = require('@sap/cds');
const { logError } = require('./handlers/logger');
const { startDailyScheduler } = require('./handlers/daily-jobs');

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

    // Baseline HTTP security headers
    app.use((_req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
        if (process.env.NODE_ENV === 'production') {
            res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }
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

    app.use('/', express.static(uiDir));
});

cds.on('error', (err, req) => {
    logError(req?.event || 'cds.error', err, {
        path: req?.path,
        method: req?.method,
        user: req?.user?.id
    });
});

cds.on('served', () => {
    startDailyScheduler();
});

module.exports = cds.server;
