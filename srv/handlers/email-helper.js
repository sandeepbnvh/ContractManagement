'use strict';

const nodemailer = require('nodemailer');

/**
 * Production-ready email helper using nodemailer with mandatory TLS.
 * In development/test (when SMTP_HOST is not set), emails are captured in an
 * in-memory outbox. In production, missing SMTP configuration fails clearly.
 * NEVER logs raw passwords, invite tokens, reset tokens, or message bodies.
 */

const _outbox = [];

function getAppUrl() {
    const raw = process.env.APP_URL || 'http://localhost:4004';
    return raw.replace(/\/+$/, '');
}

function getSmtpConfig() {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.MAIL_FROM;
    return { host, port, user, pass, from };
}

function hasFullSmtpConfig(cfg) {
    return Boolean(cfg.host && cfg.port && cfg.user && cfg.pass && cfg.from);
}

async function sendEmail({ to, subject, text, template }) {
    const cfg = getSmtpConfig();
    const isProd = process.env.NODE_ENV === 'production';

    if (!cfg.host) {
        if (isProd) {
            throw new Error('SMTP configuration is missing in production. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and MAIL_FROM.');
        }
        const message = {
            to,
            subject,
            text,
            template: template || 'generic',
            sentAt: new Date().toISOString()
        };
        _outbox.push(message);
        if (_outbox.length > 500) _outbox.shift();
        console.info(`[email] outbox template=${message.template} to=${to} subject="${subject}"`);
        return { mode: 'outbox', sent: true, sentAt: message.sentAt };
    }

    if (!hasFullSmtpConfig(cfg)) {
        throw new Error('Incomplete SMTP configuration. Required: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.');
    }

    const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.port === 465,
        requireTLS: true,
        tls: {
            minVersion: 'TLSv1.2'
        },
        auth: {
            user: cfg.user,
            pass: cfg.pass
        }
    });

    const info = await transporter.sendMail({
        from: cfg.from,
        to,
        subject,
        text
    });

    console.info(`[email] smtp template=${template || 'generic'} to=${to} subject="${subject}" id=${info.messageId || 'n/a'}`);
    return { mode: 'smtp', sent: true, messageId: info.messageId, sentAt: new Date().toISOString() };
}

function getOutbox() {
    return _outbox.slice();
}

function clearOutbox() {
    _outbox.length = 0;
}

module.exports = {
    getAppUrl,
    getSmtpConfig,
    sendEmail,
    getOutbox,
    clearOutbox
};
