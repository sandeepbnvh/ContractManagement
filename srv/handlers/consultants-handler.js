const cds = require('@sap/cds');
const crypto = require('node:crypto');
const { getNextSequenceValue } = require('./sequence-helper');
const {
    generateJWT,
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

function registerConsultantsHandlers(srv) {
    const { Consultants, Users } = srv.entities;
    const db = cds.entities('contractmanagement');
    const dbUsers = db.Users;
    const dbConsultants = db.Consultants;
    const dbBusinessPartners = db.BusinessPartners;

    if (Users) {

    // ─── Custom Action: register ──────────────────────────────────────────────
    /**
     * Registration logic by userType:
     *   ADMIN      – creates User record only.
     *   CONSULTANT – creates Consultant + User.
     *                If businessPartnerId is provided and that BP is a VENDOR
     *                → source = EXTERNAL_VENDOR, consultant.vendor = BP.
     *                Otherwise → source = INTERNAL.
     *   PARTNER    – requires businessPartnerId.
     *                Creates User linked to BusinessPartner (no consultant record).
     */
    srv.on('register', async (req) => {
        const clientIp = getClientIp(req);
        if (!checkAuthRateLimit('register', clientIp, 5)) {
            return req.reject(429, 'Too many registration attempts. Please try again later.');
        }

        const { username, password, email, userType, firstName, lastName, phone, companyName, businessPartnerId } = req.data;

        // Basic field validation
        if (!username || !password || !email || !userType) {
            return req.error(400, 'Username, Password, Email, and User Type are required.');
        }

        const pwCheck = validatePasswordPolicy(password);
        if (!pwCheck.valid) {
            return req.error(400, pwCheck.reason);
        }

        if (!['ADMIN', 'CONSULTANT', 'PARTNER'].includes(userType)) {
            return req.error(400, `Invalid User Type. Must be 'CONSULTANT' or 'PARTNER'.`);
        }

        const isAdminCaller = Boolean(req.user && req.user.is('Admin'));

        // Prevent public privilege escalation: only existing Admins may create ADMIN accounts
        if (userType === 'ADMIN' && !isAdminCaller) {
            return req.reject(403, 'Administrator accounts cannot be created via public registration.');
        }

        // Check username uniqueness
        const existingUser = await SELECT.one.from(Users).where({ username });
        if (existingUser) {
            return req.error(400, `Username '${username}' is already taken.`);
        }

        // Only allow linking a BusinessPartner directly when invoked by an authenticated Admin.
        // Public self-registration creates PARTNER accounts unlinked (pending Admin approval).
        let bp = null;
        if (businessPartnerId && isAdminCaller) {
            const bpRef = String(businessPartnerId).trim();
            bp = await SELECT.one.from(dbBusinessPartners).where({ bpNumber: bpRef });
            if (!bp) {
                bp = await SELECT.one.from(dbBusinessPartners).where({ ID: bpRef });
            }
            if (!bp) {
                return req.error(404, `Business Partner '${bpRef}' not found.`);
            }
        }

        const cleanFirstName = (firstName || '').trim();
        const cleanLastName = (lastName || '').trim();
        const cleanPhone = (phone || '').trim() || null;
        const cleanCompanyName = (companyName || '').trim() || null;

        const userId = cds.utils.uuid();
        let consultantId = null;

        // ── CONSULTANT path ──────────────────────────────────────────────────
        if (userType === 'CONSULTANT') {
            if (!cleanFirstName || !cleanLastName) {
                return req.error(400, 'First Name and Last Name are required for Consultant registration.');
            }

            const nextEmpId = await getNextSequenceValue(dbConsultants, 'employeeId', 'EMP');
            consultantId = cds.utils.uuid();

            // Determine source: EXTERNAL_VENDOR if linked to a VENDOR BP (by Admin)
            let source_code = 'INTERNAL';
            let vendor_ID = null;
            if (bp && (bp.roleType_code === 'VENDOR' || bp.roleType_code === 'BOTH')) {
                source_code = 'EXTERNAL_VENDOR';
                vendor_ID = bp.ID;
            }

            await INSERT.into(dbConsultants).entries({
                ID: consultantId,
                firstName: cleanFirstName,
                lastName: cleanLastName,
                fullName: `${nextEmpId} - ${cleanFirstName} ${cleanLastName}`.trim(),
                email,
                phone: cleanPhone,
                status_code: 'ACTIVE',
                employeeId: nextEmpId,
                billingType: 'HOURLY',
                source_code,
                vendor_ID
            });
        }

        // ── Create User record ────────────────────────────────────────────────
        await INSERT.into(dbUsers).entries({
            ID: userId,
            username,
            password: hashPassword(password),
            email,
            firstName: cleanFirstName || null,
            lastName: cleanLastName || null,
            phone: cleanPhone,
            companyName: cleanCompanyName,
            isApproved: isAdminCaller,
            userType_code: userType,
            consultant_ID: consultantId,
            businessPartner_ID: bp ? bp.ID : null
        });

        return await SELECT.one.from(Users).where({ ID: userId });
    });

    // ─── Custom Action: login ─────────────────────────────────────────────────
    srv.on('login', async (req) => {
        const { username, password } = req.data;
        const clientIp = getClientIp(req);
        const normalizedUser = String(username || '').trim().toLowerCase();

        if (!checkAuthRateLimit('login-ip', clientIp, 20)) {
            return req.reject(429, 'Too many login attempts. Please try again later.');
        }
        if (normalizedUser && isAuthRateLimited('login-user', normalizedUser, 10)) {
            return req.reject(429, 'Too many failed login attempts for this account. Please try again later.');
        }

        if (!username || !password) {
            return req.error(400, 'Username and Password are required.');
        }

        const user = await SELECT.one.from(dbUsers).where({ username });
        if (!user || !verifyPassword(password, user.password)) {
            if (normalizedUser) {
                recordAuthRateLimitFailure('login-user', normalizedUser);
            }
            return req.error(401, 'Invalid username or password.');
        }

        clearAuthRateLimit('login-user', normalizedUser);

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

        return {
            token,
            userType: user.userType_code,
            username: user.username,
            consultantId: user.consultant_ID || null,
            businessPartnerId: user.businessPartner_ID || null
        };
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
        if (!checkAuthRateLimit('accept-invite', clientIp, 15)) {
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
            return req.error(400, 'Invalid or expired invitation link.');
        }

        const expiresMs = user.inviteTokenExpires ? new Date(user.inviteTokenExpires).getTime() : 0;
        if (!expiresMs || Date.now() > expiresMs) {
            return req.error(400, 'Invalid or expired invitation link.');
        }

        const nowIso = new Date().toISOString();
        await UPDATE(dbUsers).set({
            password: hashPassword(newPassword),
            inviteTokenHash: null,
            inviteTokenExpires: null,
            inviteAcceptedAt: nowIso,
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
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
        const inviteLink = buildInviteLink(rawToken);

        await UPDATE(dbUsers).set({
            inviteTokenHash: tokenHash,
            inviteTokenExpires: expiresAt,
            inviteSentAt: nowIso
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
    const RESET_TTL_MS = 60 * 60 * 1000;
    const GENERIC_FORGOT_MSG = 'If an account exists for that email, a password reset link has been sent.';
    srv.on('forgotPassword', async (req) => {
        const clientIp = getClientIp(req);
        if (!checkAuthRateLimit('forgot-password', clientIp, 10)) {
            return req.reject(429, 'Too many requests. Please try again later.');
        }
        const email = String(req.data?.email || '').trim().toLowerCase();
        if (!email) {
            return GENERIC_FORGOT_MSG;
        }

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
        if (!checkAuthRateLimit('reset-complete', clientIp, 15)) {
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
            return req.error(400, 'Invalid or expired reset link.');
        }
        const expiresMs = user.resetTokenExpires ? new Date(user.resetTokenExpires).getTime() : 0;
        if (!expiresMs || Date.now() > expiresMs) {
            return req.error(400, 'Invalid or expired reset link.');
        }

        await UPDATE(dbUsers).set({
            password: hashPassword(newPassword),
            resetTokenHash: null,
            resetTokenExpires: null
        }).where({ ID: user.ID });

        return 'Password reset successfully. You can now sign in.';
    });

    } // end if (Users)

    if (!Consultants) return;

    // ─── Enforce editable field whitelist for non-Admins (active & draft) ────
    const SYSTEM_KEYS = new Set(['ID', 'IsActiveEntity', 'HasActiveEntity', 'HasDraftEntity', 'DraftAdministrativeData_DraftUUID']);
    const ALLOWED_CONSULTANT_FIELDS = new Set([
        'phone', 'email', 'addressLine1', 'addressLine2', 'city', 'state', 'postalCode',
        'country_code', 'bankName', 'bankAccountNumber', 'bankRoutingNumber', 'swiftCode'
    ]);
    const consMutTargets = [Consultants];
    if (Consultants.drafts) consMutTargets.push(Consultants.drafts);
    srv.before(['UPDATE', 'PATCH'], consMutTargets, async (req) => {
        if (req.user && req.user.is('Admin')) return;
        for (const key of Object.keys(req.data || {})) {
            if (!SYSTEM_KEYS.has(key) && !ALLOWED_CONSULTANT_FIELDS.has(key)) {
                return req.reject(403, `Forbidden: You cannot modify consultant field '${key}'.`);
            }
        }
    });

    // ─── ABAC: Scope Consultants reads (deny-by-default on missing attr) ──────
    srv.before('READ', Consultants, async (req) => {
        const isAdmin      = req.user && req.user.is('Admin');
        const isConsultant = req.user && req.user.is('Consultant');
        const isPartner    = req.user && req.user.is('Partner');

        if (isAdmin) return;

        const consultantId = req.user && req.user.attr && req.user.attr.consultantId;
        const bpId         = req.user && req.user.attr && req.user.attr.businessPartnerId;

        if (isConsultant) {
            req.query.where(consultantId ? { ID: consultantId } : { ID: '__NO_ACCESS__' });
        } else if (isPartner) {
            req.query.where(bpId ? { vendor_ID: bpId } : { ID: '__NO_ACCESS__' });
        } else {
            req.query.where({ ID: '__NO_ACCESS__' });
        }
    });

    // ─── ABAC: Scope Projects reads (only assigned / partner projects) ────────
    const { Projects: SrvProjects } = srv.entities;
    const dbProjectAssignments = db.ProjectAssignments;
    if (SrvProjects) {
        const projectTargets = [SrvProjects];
        if (SrvProjects.drafts) projectTargets.push(SrvProjects.drafts);
        srv.before('READ', projectTargets, async (req) => {
            const isAdmin      = req.user && req.user.is('Admin');
            const isConsultant = req.user && req.user.is('Consultant');
            const isPartner    = req.user && req.user.is('Partner');
            if (isAdmin) return;

            const consultantId = req.user && req.user.attr && req.user.attr.consultantId;
            const bpId         = req.user && req.user.attr && req.user.attr.businessPartnerId;

            if (isConsultant) {
                if (!consultantId) {
                    req.query.where({ ID: '__NO_ACCESS__' });
                    return;
                }
                const assigns = await SELECT.from(dbProjectAssignments)
                    .columns('project_ID')
                    .where({ consultant_ID: consultantId });
                const ids = [...new Set(assigns.map(a => a.project_ID).filter(Boolean))];
                req.query.where(ids.length ? { ID: { in: ids } } : { ID: '__NO_ACCESS__' });
            } else if (isPartner) {
                req.query.where(bpId ? { customer_ID: bpId } : { ID: '__NO_ACCESS__' });
            } else {
                req.query.where({ ID: '__NO_ACCESS__' });
            }
        });
    }

    // ─── GDPR: Redact bank / financial fields ─────────────────────────────────
    srv.after('READ', Consultants, async (results, req) => {
        const isAdmin = req.user && req.user.is('Admin');
        const authorizedConsultantId = req.user && req.user.attr && req.user.attr.consultantId;

        const items = Array.isArray(results) ? results : [results];
        for (const item of items) {
            if (item && !isAdmin && item.ID !== authorizedConsultantId) {
                item.bankName          = null;
                item.bankAccountNumber = null;
                item.bankRoutingNumber = null;
                item.swiftCode         = null;
            }
        }
    });

    // ─── Auto-calculate fullName ──────────────────────────────────────────────
    const calculateFullName = async (req) => {
        const { firstName, lastName } = req.data;
        if (firstName !== undefined || lastName !== undefined || req.data.employeeId !== undefined) {
            let fName = firstName;
            let lName = lastName;
            const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            let existing = null;
            if ((req.event === 'UPDATE' || req.event === 'PATCH') && targetId) {
                const table = req.target.isDraft ? Consultants.drafts : Consultants;
                existing = await SELECT.one.from(table).where({ ID: targetId });
                if (existing) {
                    if (fName === undefined) fName = existing.firstName;
                    if (lName === undefined) lName = existing.lastName;
                }
            }
            let empId = req.data.employeeId;
            if (!empId) {
                if (existing) {
                    empId = existing.employeeId;
                } else {
                    empId = await getNextSequenceValue(dbConsultants, 'employeeId', 'EMP');
                    req.data.employeeId = empId;
                }
            }
            req.data.fullName = `${empId ? empId + ' - ' : ''}${fName || ''} ${lName || ''}`.trim();
        }
    };
    srv.before(['CREATE', 'UPDATE', 'PATCH'], Consultants, calculateFullName);
    srv.before(['CREATE', 'UPDATE', 'PATCH'], 'Consultants.drafts', calculateFullName);

    // ─── Validate EXTERNAL_VENDOR consultant has a vendor link ───────────────
    srv.before(['CREATE', 'UPDATE'], Consultants, async (req) => {
        const source = req.data.source_code;
        if (source === 'EXTERNAL_VENDOR') {
            const vendorId = req.data.vendor_ID;
            if (!vendorId) {
                return req.error(400, 'A vendor (Business Partner) must be specified for EXTERNAL_VENDOR consultants.');
            }
            const bp = await SELECT.one.from(dbBusinessPartners).where({ ID: vendorId });
            if (!bp) {
                return req.error(404, `Business Partner with ID '${vendorId}' not found.`);
            }
            if (bp.roleType_code !== 'VENDOR' && bp.roleType_code !== 'BOTH') {
                return req.error(400, `The linked Business Partner must have roleType VENDOR or BOTH.`);
            }
        }
    });
}

module.exports = { registerConsultantsHandlers };
