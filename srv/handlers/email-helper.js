'use strict';

/**
 * Lightweight email helper.
 * When SMTP_HOST is not configured, emails are captured in an in-memory outbox
 * (safe for development/tests) and only non-sensitive metadata is logged.
 * NEVER logs raw passwords, invite tokens, or reset tokens.
 */

const _outbox = [];

function getAppUrl() {
    const raw = process.env.APP_URL || 'http://localhost:4004';
    return raw.replace(/\/+$/, '');
}

async function sendEmail({ to, subject, text, template }) {
    const message = {
        to,
        subject,
        text,
        template: template || 'generic',
        sentAt: new Date().toISOString()
    };

    _outbox.push(message);

    // Keep outbox bounded in long-running dev processes
    if (_outbox.length > 500) {
        _outbox.shift();
    }

    // Log ONLY non-sensitive metadata (no body/links/tokens)
    console.info(`[email] queued template=${message.template} to=${to} subject="${subject}"`);
    return { queued: true, sentAt: message.sentAt };
}

function getOutbox() {
    return _outbox.slice();
}

function clearOutbox() {
    _outbox.length = 0;
}

module.exports = {
    getAppUrl,
    sendEmail,
    getOutbox,
    clearOutbox
};
