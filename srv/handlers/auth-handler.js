'use strict';

const cds = require('@sap/cds');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const {
    generateJWT,
    getJwtSecret,
    revokeJwtId,
    hashPassword,
    verifyPassword,
    validatePasswordPolicy,
    checkAuthRateLimit,
    isAuthRateLimited,
    recordAuthRateLimitFailure,
    clearAuthRateLimit
} = require('./auth-helper');
const { getAppUrl, sendEmail } = require('./email-helper');

const INVITE_TTL_MS = 48 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
const GENERIC_FORGOT_MSG = 'If an account exists for that email, a password reset link has been sent.';

function hashToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function generateRawToken() {
    return crypto.randomBytes(32).toString('base64url');
}

function buildInviteLink(rawToken) {
    return `${getAppUrl()}/#/set-password?token=${encodeURIComponent(rawToken)}`;
}

function getClientIp(req) {
    const httpReq = req.http?.req;
    return httpReq?.ip || httpReq?.socket?.remoteAddress || 'unknown';
}

function registerAuthHandlers(srv) {
    const { Users } = srv.entities;
    if (!Users) return;

    const db = cds.entities('contractmanagement');
    const dbUsers = db.Users;
    const dbConsultants = db.Consultants;
    const dbBusinessPartners = db.BusinessPartners;

    // ─── Custom Action: login ─────────────────────────────────────────────────
    srv.on('login', async (req) => {
        const { username, password } = req.data;
        const clientIp = getClientIp(req);
        const normalizedUser = String(username || '').trim().toLowerCase();

        if (!(await checkAuthRateLimit('login-ip', clientIp, 20))) {
            return req.reject(429, 'Too many login attempts. Please try again later.');
        }
        if (normalizedUser && await isAuthRateLimited('login-user', normalizedUser, 10)) {
            return req.reject(429, 'Too many failed login attempts for this account. Please try again later.');
        }

        if (!username || !password) {
            return req.error(400, 'Username and Password are required.');
        }

        const user = await SELECT.one.from(dbUsers).where({ username });
        if (!user || !verifyPassword(password, user.password)) {
            if (normalizedUser) {
                await recordAuthRateLimitFailure('login-user', normalizedUser);
            }
            return req.error(401, 'Invalid username or password.');
        }

        await clearAuthRateLimit('login-user', normalizedUser);

        if (user.isDisabled === true) {
            return req.reject(403, 'Your account has been disabled. Please contact an Administrator.');
        }
        if (user.isApproved === false) {
            return req.reject(403, 'Your account is pending Administrator approval.');
        }
        if (user.userType_code === 'PARTNER' && !user.businessPartner_ID) {
            return req.reject(403, 'Your Partner account is pending Administrator approval and company assignment.');
        }

        const token = generateJWT({
            username: user.username,
            userType: user.userType_code,
            consultantId: user.consultant_ID || null,
            businessPartnerId: user.businessPartner_ID || null
        });

        const res = req.http?.res;
        if (res && typeof res.cookie === 'function') {
            const isSecure = process.env.NODE_ENV === 'production'
                || Boolean(req.http?.req?.secure)
                || req.http?.req?.headers?.['x-forwarded-proto'] === 'https';
            res.cookie('jwt_token', token, {
                httpOnly: true,
                secure: isSecure,
                sameSite: 'lax',
                path: '/',
                maxAge: 24 * 60 * 60 * 1000
            });
            const csrfToken = crypto.randomBytes(24).toString('hex');
            res.cookie('XSRF-TOKEN', csrfToken, {
                httpOnly: false,
                secure: isSecure,
                sameSite: 'lax',
                path: '/',
                maxAge: 24 * 60 * 60 * 1000
            });
        }

        return {
            token,
            userType: user.userType_code,
            username: user.username,
            consultantId: user.consultant_ID || null,
            businessPartnerId: user.businessPartner_ID || null
        };
    });

    // ─── Server-side Logout ───────────────────────────────────────────────────
    srv.on('logout', async (req) => {
        const httpReq = req.http?.req;
        const res = req.http?.res;
        const authHeader = httpReq?.headers?.authorization || '';
        const rawToken = (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null)
            || httpReq?.cookies?.jwt_token;
        if (rawToken) {
            try {
                const decoded = jwt.verify(rawToken, getJwtSecret(), { algorithms: ['HS256'] });
                if (decoded?.jti) revokeJwtId(decoded.jti, decoded.exp);
                if (decoded?.username) {
                    await UPDATE(dbUsers)
                        .set({ passwordChangedAt: new Date().toISOString() })
                        .where({ username: decoded.username });
                }
            } catch {
                // Ignore invalid/expired tokens during logout
            }
        }
        if (res && typeof res.clearCookie === 'function') {
            res.clearCookie('jwt_token', { path: '/' });
            res.clearCookie('XSRF-TOKEN', { path: '/' });
        }
        return true;
    });

    // ─── Custom Action: inviteUser (Admin only) ───────────────────────────────
    srv.on('inviteUser', async (req) => {
        if (!req.user || !req.user.is('Admin')) {
            return req.reject(403, 'Only Administrators can invite users.');
        }

        const { entityType, recordId, email, username } = req.data || {};
        const role = String(entityType || '').trim().toUpperCase();
        if (!['CONSULTANT', 'PARTNER'].includes(role)) {
            return req.error(400, "entityType must be 'CONSULTANT' or 'PARTNER'.");
        }
        if (!recordId) {
            return req.error(400, 'recordId is required.');
        }

        let targetRecord = null;
        let existingLink = null;
        if (role === 'CONSULTANT') {
            targetRecord = await SELECT.one.from(dbConsultants).where({ ID: recordId });
            if (!targetRecord) return req.error(404, 'Consultant not found.');
            existingLink = await SELECT.one.from(dbUsers).columns('ID', 'username').where({ consultant_ID: recordId });
        } else {
            targetRecord = await SELECT.one.from(dbBusinessPartners).where({ ID: recordId });
            if (!targetRecord) return req.error(404, 'Business Partner not found.');
            existingLink = await SELECT.one.from(dbUsers).columns('ID', 'username').where({ businessPartner_ID: recordId });
        }

        if (existingLink) {
            return req.reject(409, `A user account ('${existingLink.username}') is already linked to this ${role === 'CONSULTANT' ? 'Consultant' : 'Business Partner'}.`);
        }

        const inviteEmail = String(email || targetRecord.email || '').trim();
        if (!inviteEmail) {
            return req.error(400, 'Email address is required to send an invitation.');
        }

        let inviteUsername = String(username || '').trim();
        if (!inviteUsername) {
            const base = inviteEmail.split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '_').toLowerCase() || role.toLowerCase();
            inviteUsername = base;
            const taken = await SELECT.one.from(dbUsers).columns('ID').where({ username: inviteUsername });
            if (taken) {
                inviteUsername = `${base}_${crypto.randomBytes(2).toString('hex')}`;
            }
        } else {
            const taken = await SELECT.one.from(dbUsers).columns('ID').where({ username: inviteUsername });
            if (taken) {
                return req.reject(409, `Username '${inviteUsername}' is already taken.`);
            }
        }

        const rawToken = generateRawToken();
        const tokenHash = hashToken(rawToken);
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
        const userId = cds.utils.uuid();
        const inviteLink = buildInviteLink(rawToken);

        await INSERT.into(dbUsers).entries({
            ID: userId,
            username: inviteUsername,
            password: hashPassword(generateRawToken() + '!Aa1'),
            email: inviteEmail,
            firstName: targetRecord.firstName || null,
            lastName: targetRecord.lastName || null,
            phoneCountryCode: targetRecord.phoneCountryCode || '+91',
            phone: targetRecord.phone || null,
            companyName: role === 'PARTNER' ? (targetRecord.name || null) : null,
            isApproved: true,
            isDisabled: false,
            userType_code: role,
            consultant_ID: role === 'CONSULTANT' ? recordId : null,
            businessPartner_ID: role === 'PARTNER' ? recordId : null,
            inviteTokenHash: tokenHash,
            inviteTokenExpires: expiresAt,
            inviteSentAt: nowIso
        });

        await sendEmail({
            to: inviteEmail,
            subject: 'You are invited to Contract Management',
            template: 'user-invite',
            text: `Hello,\n\nYou have been invited to Contract Management.\nSet your password within 48 hours using this link:\n${inviteLink}\n\nUsername: ${inviteUsername}`
        });

        return {
            userId,
            username: inviteUsername,
            email: inviteEmail,
            userType: role,
            inviteLink,
            expiresAt
        };
    });

    // ─── Custom Action: acceptInvite (public, single-use hashed token) ────────
    srv.on('acceptInvite', async (req) => {
        const clientIp = getClientIp(req);
        if (!(await checkAuthRateLimit('accept-invite', clientIp, 15))) {
            return req.reject(429, 'Too many attempts. Please try again later.');
        }

        const { token, newPassword } = req.data || {};
        if (!token || !newPassword) {
            return req.error(400, 'Invitation token and new password are required.');
        }

        const pwCheck = validatePasswordPolicy(newPassword);
        if (!pwCheck.valid) {
            return req.error(400, pwCheck.reason);
        }

        const tokenHash = hashToken(token);
        const user = await SELECT.one.from(dbUsers).where({ inviteTokenHash: tokenHash });
        if (!user || user.isDisabled === true) {
            return req.error(400, 'This invitation link is invalid or has already been used.');
        }

        const expiresMs = user.inviteTokenExpires ? new Date(user.inviteTokenExpires).getTime() : 0;
        if (!expiresMs || Date.now() > expiresMs) {
            return req.error(400, 'This invitation link has expired. Please ask your Administrator to resend it.');
        }

        await UPDATE(dbUsers).set({
            password: hashPassword(newPassword),
            inviteTokenHash: null,
            inviteTokenExpires: null,
            inviteAcceptedAt: new Date().toISOString(),
            isApproved: true
        }).where({ ID: user.ID });

        return 'Password set successfully. You can now sign in.';
    });

    // ─── Custom Action: resendInvite (Admin only) ─────────────────────────────
    srv.on('resendInvite', async (req) => {
        if (!req.user || !req.user.is('Admin')) {
            return req.reject(403, 'Only Administrators can resend invitations.');
        }
        const { userId } = req.data || {};
        if (!userId) return req.error(400, 'userId is required.');

        const user = await SELECT.one.from(dbUsers).where({ ID: userId });
        if (!user) return req.error(404, 'User not found.');
        if (user.isDisabled === true) return req.error(400, 'Cannot invite a disabled user.');
        if (user.inviteAcceptedAt) return req.error(400, 'User has already accepted their invitation.');

        const rawToken = generateRawToken();
        const tokenHash = hashToken(rawToken);
        const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
        const inviteLink = buildInviteLink(rawToken);

        await UPDATE(dbUsers).set({
            inviteTokenHash: tokenHash,
            inviteTokenExpires: expiresAt,
            inviteSentAt: new Date().toISOString()
        }).where({ ID: userId });

        await sendEmail({
            to: user.email,
            subject: 'Your Contract Management invitation link',
            template: 'user-invite',
            text: `Hello,\n\nHere is your new invitation link (valid for 48 hours):\n${inviteLink}\n\nUsername: ${user.username}`
        });

        return { inviteLink, expiresAt };
    });

    // ─── Custom Action: revokeInvite (Admin only) ─────────────────────────────
    srv.on('revokeInvite', async (req) => {
        if (!req.user || !req.user.is('Admin')) {
            return req.reject(403, 'Only Administrators can revoke invitations.');
        }
        const { userId } = req.data || {};
        if (!userId) return req.error(400, 'userId is required.');

        const user = await SELECT.one.from(dbUsers).where({ ID: userId });
        if (!user) return req.error(404, 'User not found.');

        await UPDATE(dbUsers).set({
            inviteTokenHash: null,
            inviteTokenExpires: null
        }).where({ ID: userId });

        return 'Invitation revoked.';
    });

    // ─── Custom Action: disableUser (Admin only, immediate JWT revocation) ────
    srv.on('disableUser', async (req) => {
        if (!req.user || !req.user.is('Admin')) {
            return req.reject(403, 'Only Administrators can disable or enable users.');
        }
        const { userId, disabled = true } = req.data || {};
        if (!userId) return req.error(400, 'userId is required.');

        const user = await SELECT.one.from(dbUsers).where({ ID: userId });
        if (!user) return req.error(404, 'User not found.');

        await UPDATE(dbUsers).set({ isDisabled: Boolean(disabled) }).where({ ID: userId });
        return disabled ? 'User disabled.' : 'User re-enabled.';
    });

    // ─── Custom Action: forgotPassword (public, no account enumeration) ───────
    srv.on('forgotPassword', async (req) => {
        const clientIp = getClientIp(req);
        if (!(await checkAuthRateLimit('forgot-password', clientIp, 10))) {
            return req.reject(429, 'Too many requests. Please try again later.');
        }
        const email = String(req.data?.email || '').trim().toLowerCase();
        if (!email) return GENERIC_FORGOT_MSG;

        const user = await SELECT.one.from(dbUsers).where({ email });
        if (user && user.isDisabled !== true) {
            const rawToken = generateRawToken();
            const tokenHash = hashToken(rawToken);
            const expiresAt = new Date(Date.now() + RESET_TTL_MS).toISOString();
            const resetLink = `${getAppUrl()}/#/reset-password?token=${encodeURIComponent(rawToken)}`;

            await UPDATE(dbUsers).set({
                resetTokenHash: tokenHash,
                resetTokenExpires: expiresAt
            }).where({ ID: user.ID });

            await sendEmail({
                to: user.email,
                subject: 'Reset your Contract Management password',
                template: 'password-reset',
                text: `Hello,\n\nUse this link within 1 hour to reset your password:\n${resetLink}\n\nIf you did not request this, ignore this email.`
            });
        }

        return GENERIC_FORGOT_MSG;
    });

    // ─── Custom Action: completePasswordReset (public, single-use token) ──────
    srv.on('completePasswordReset', async (req) => {
        const clientIp = getClientIp(req);
        if (!(await checkAuthRateLimit('reset-complete', clientIp, 15))) {
            return req.reject(429, 'Too many attempts. Please try again later.');
        }
        const { token, newPassword } = req.data || {};
        if (!token || !newPassword) {
            return req.error(400, 'Reset token and new password are required.');
        }
        const pwCheck = validatePasswordPolicy(newPassword);
        if (!pwCheck.valid) {
            return req.error(400, pwCheck.reason);
        }

        const tokenHash = hashToken(token);
        const user = await SELECT.one.from(dbUsers).where({ resetTokenHash: tokenHash });
        if (!user || user.isDisabled === true) {
            return req.error(400, 'This password reset link is invalid or has already been used.');
        }
        const expiresMs = user.resetTokenExpires ? new Date(user.resetTokenExpires).getTime() : 0;
        if (!expiresMs || Date.now() > expiresMs) {
            return req.error(400, 'This password reset link has expired. Please request a new reset link.');
        }

        await UPDATE(dbUsers).set({
            password: hashPassword(newPassword),
            resetTokenHash: null,
            resetTokenExpires: null,
            passwordChangedAt: new Date().toISOString()
        }).where({ ID: user.ID });

        return 'Password reset successfully. You can now sign in.';
    });
}

module.exports = { registerAuthHandlers };
