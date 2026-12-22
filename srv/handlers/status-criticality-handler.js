'use strict';

const POSITIVE = new Set(['ACTIVE', 'APPROVED', 'PAID', 'COMPLETED', 'CLOSED']);
const CRITICAL = new Set(['DRAFT', 'PENDING', 'RECEIVED', 'SUBMITTED', 'PLANNING', 'ON_HOLD', 'BENCH', 'ON_LEAVE']);
const NEGATIVE = new Set(['REJECTED', 'OVERDUE', 'INACTIVE', 'BLOCKED', 'CANCELLED', 'EXPIRED', 'TERMINATED']);

function getStatusCriticality(statusCode) {
    const s = String(statusCode || '').toUpperCase();
    if (POSITIVE.has(s)) return 3; // Green + check icon
    if (CRITICAL.has(s)) return 2; // Amber + warning icon
    if (NEGATIVE.has(s)) return 1; // Red + error icon
    return 0;                      // Neutral
}

function registerStatusCriticalityHandlers(srv) {
    srv.after('READ', '*', (data) => {
        if (!data) return;
        const rows = Array.isArray(data) ? data : [data];
        for (const row of rows) {
            if (row && typeof row === 'object' && 'status_code' in row) {
                row.statusCriticality = getStatusCriticality(row.status_code);
            }
        }
    });
}

module.exports = { registerStatusCriticalityHandlers, getStatusCriticality };
