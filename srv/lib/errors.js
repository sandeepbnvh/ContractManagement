'use strict';

const cds = require('@sap/cds');

/**
 * Create a CAP-native Error with HTTP status, optional OData error code, and field target.
 * Can be thrown directly or returned via req.reject / req.error.
 */
function appError(status, message, { code, target } = {}) {
    return new cds.error(message, {
        status,
        code: code || String(status),
        ...(target ? { target } : {})
    });
}

function throwBadRequest(message, opts) {
    throw appError(400, message, opts);
}

function throwForbidden(message = 'Forbidden.', opts) {
    throw appError(403, message, opts);
}

function throwNotFound(message = 'Record not found.', opts) {
    throw appError(404, message, opts);
}

function throwConflict(message, opts) {
    throw appError(409, message, opts);
}

/**
 * Enforce that req.user has at least one of the required CAP roles.
 * Throws a 403 cds.error if unauthorized.
 */
function requireRole(req, roles, message) {
    const allowed = Array.isArray(roles) ? roles : [roles];
    const ok = allowed.some((r) => req?.user?.is?.(r));
    if (!ok) {
        throwForbidden(message || `Forbidden: requires role ${allowed.join(' or ')}.`);
    }
}

function isUniqueConstraintError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return code === '23505' || code === 'SQLITE_CONSTRAINT_UNIQUE' || msg.includes('unique') || msg.includes('duplicate');
}

function isForeignKeyError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return code === '23503' || code === 'SQLITE_CONSTRAINT_FOREIGNKEY' || msg.includes('foreign key');
}

module.exports = {
    appError,
    throwBadRequest,
    throwForbidden,
    throwNotFound,
    throwConflict,
    requireRole,
    isUniqueConstraintError,
    isForeignKeyError
};
