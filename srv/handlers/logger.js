'use strict';

const pino = require('pino');

const SENSITIVE_KEY_RE = /password|token|secret|authorization|cookie|api[-_]?key|credential|bankaccount|iban|ifsc|swift|routing|gstin|\bpan\b|\btan\b|taxid|ssn/i;
const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const SCRYPT_RE = /scrypt\$[^\s$]+\$[^\s]+/gi;
const KV_SECRET_RE = /(password|token|secret|api[-_]?key)\s*[:=]\s*[^\s,;]+/gi;

const pinoLogger = pino({
    level: process.env.LOG_LEVEL || 'info',
    redact: {
        paths: [
            '*.password', '*.newPassword', '*.token', '*.secret',
            '*.authorization', '*.cookie', '*.apiKey', '*.inviteToken',
            '*.resetTokenHash', '*.bankAccountNumber', '*.swiftCode', '*.gstin', '*.pan'
        ],
        censor: '[REDACTED]'
    }
});

function scrubString(str) {
    return str
        .replace(JWT_RE, '[REDACTED_JWT]')
        .replace(SCRYPT_RE, '[REDACTED_HASH]')
        .replace(KV_SECRET_RE, '$1=[REDACTED]');
}

function redactSecrets(value, seen = new WeakSet()) {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return scrubString(value);
    if (typeof value !== 'object') return value;
    if (seen.has(value)) return '[Circular]';
    seen.add(value);

    if (Array.isArray(value)) {
        return value.map(item => redactSecrets(item, seen));
    }

    const out = {};
    for (const [k, v] of Object.entries(value)) {
        out[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : redactSecrets(v, seen);
    }
    return out;
}

function formatErrorLog(context, err, meta = {}) {
    const payload = {
        level: 'error',
        timestamp: new Date().toISOString(),
        context: String(context || 'app'),
        message: scrubString(String(err?.message || err || 'Unknown error')),
        code: err?.code || err?.status || undefined,
        meta: redactSecrets(meta)
    };
    return JSON.stringify(payload);
}

function logError(context, err, meta = {}) {
    const cleanMeta = redactSecrets(meta);
    const cleanMsg = scrubString(String(err?.message || err || 'Unknown error'));
    pinoLogger.error({ context: String(context || 'app'), code: err?.code || err?.status, meta: cleanMeta }, cleanMsg);

    const webhookUrl = process.env.ALERT_WEBHOOK_URL;
    if (webhookUrl && typeof fetch === 'function') {
        let validUrl = false;
        try {
            const parsed = new URL(webhookUrl);
            validUrl = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
        } catch {
            validUrl = false;
        }
        if (validUrl) {
            fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: formatErrorLog(context, err, meta),
                signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
            }).catch(() => { /* never crash on alert delivery failure */ });
        }
    }
}

function logInfo(context, meta = {}) {
    pinoLogger.info({ context: String(context || 'app'), meta: redactSecrets(meta) }, String(context || 'info'));
}

async function sendAlert(context, err, meta = {}) {
    const webhookUrl = process.env.ALERT_WEBHOOK_URL;
    if (!webhookUrl || typeof fetch !== 'function') {
        return { sent: false, reason: 'ALERT_WEBHOOK_URL not configured' };
    }
    let validUrl = false;
    try {
        const parsed = new URL(webhookUrl);
        validUrl = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
    } catch {
        validUrl = false;
    }
    if (!validUrl) return { sent: false, reason: 'Invalid ALERT_WEBHOOK_URL' };
    try {
        const res = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: formatErrorLog(context, err, meta),
            signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
        });
        return { sent: res.ok, status: res.status };
    } catch (e) {
        return { sent: false, reason: e.message };
    }
}

module.exports = {
    redactSecrets,
    formatErrorLog,
    logError,
    logInfo,
    sendAlert
};
