const cds = require('@sap/cds');
const { getNextSequenceValue } = require('./sequence-helper');
const {
    generateJWT,
    hashPassword,
    verifyPassword,
    validatePasswordPolicy,
    checkAuthRateLimit
} = require('./auth-helper');

function getClientIp(req) {
    const httpReq = req.http?.req;
    const xff = httpReq?.headers?.['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
        return xff.split(',')[0].trim();
    }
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
        if (!checkAuthRateLimit('login', `${clientIp}:${(username || '').toLowerCase()}`, 10)) {
            return req.reject(429, 'Too many login attempts. Please try again later.');
        }

        if (!username || !password) {
            return req.error(400, 'Username and Password are required.');
        }

        const user = await SELECT.one.from(dbUsers).where({ username });
        if (!user || !verifyPassword(password, user.password)) {
            return req.error(401, 'Invalid username or password.');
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

    // ─── Custom Action: googleAuth ─────────────────────────────────────────────
    srv.on('googleAuth', async (req) => {
        const { idToken, userType, firstName, lastName, businessPartnerId } = req.data;

        if (!idToken) {
            return req.error(400, 'idToken is required.');
        }

        const expectedClientId = process.env.GOOGLE_CLIENT_ID;
        if (process.env.NODE_ENV === 'production' && !expectedClientId) {
            return req.error(500, 'Google authentication is not configured on this server.');
        }

        let payload;
        try {
            const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
            if (!verifyRes.ok) {
                return req.error(401, 'Invalid or expired Google ID Token.');
            }
            payload = await verifyRes.json();
            if (expectedClientId && payload.aud !== expectedClientId) {
                return req.error(401, 'Google ID Token audience mismatch.');
            }
            if (payload.email_verified !== true && payload.email_verified !== 'true') {
                return req.error(401, 'Google email is not verified.');
            }
        } catch (e) {
            return req.error(401, 'Failed to verify Google ID Token: ' + e.message);
        }

        const { email, name, sub: googleId, given_name, family_name } = payload;
        if (!email) {
            return req.error(400, 'Google ID Token does not contain an email address.');
        }

        let user = await SELECT.one.from(Users).where({ email });

        if (!user) {
            if (!userType) {
                return {
                    requiresSignUp: true,
                    email,
                    firstName: given_name || name || '',
                    lastName: family_name || '',
                    token: '',
                    userType: '',
                    username: '',
                    consultantId: null,
                    businessPartnerId: null
                };
            }

            if (!['CONSULTANT', 'PARTNER'].includes(userType)) {
                return req.error(403, `Self-registration is only allowed for 'CONSULTANT' or 'PARTNER' accounts.`);
            }

            const username = email.split('@')[0] + '_google';
            const existingUser = await SELECT.one.from(Users).where({ username });
            if (existingUser) {
                return req.error(400, `Username '${username}' generated from Google email is already taken.`);
            }

            let bp = null;
            if (businessPartnerId) {
                bp = await SELECT.one.from(dbBusinessPartners).where({ ID: businessPartnerId });
                if (!bp) {
                    return req.error(404, `Business Partner with ID '${businessPartnerId}' not found.`);
                }
            }

            if (userType === 'PARTNER' && !bp) {
                return req.error(400, `User Type 'PARTNER' requires a valid businessPartnerId.`);
            }

            const userId = cds.utils.uuid();
            let consultantId = null;

            if (userType === 'CONSULTANT') {
                const sFN = firstName || given_name || 'Google';
                const sLN = lastName || family_name || 'User';
                const nextEmpId = await getNextSequenceValue(dbConsultants, 'employeeId', 'EMP');
                consultantId = cds.utils.uuid();

                let source_code = 'INTERNAL';
                let vendor_ID = null;
                if (bp && (bp.roleType_code === 'VENDOR' || bp.roleType_code === 'BOTH')) {
                    source_code = 'EXTERNAL_VENDOR';
                    vendor_ID = bp.ID;
                }

                await INSERT.into(dbConsultants).entries({
                    ID: consultantId,
                    firstName: sFN,
                    lastName: sLN,
                    fullName: `${nextEmpId} - ${sFN} ${sLN}`.trim(),
                    email,
                    status_code: 'ACTIVE',
                    employeeId: nextEmpId,
                    billingType: 'HOURLY',
                    source_code,
                    vendor_ID
                });
            }

            await INSERT.into(dbUsers).entries({
                ID: userId,
                username,
                password: hashPassword('google_authenticated_' + cds.utils.uuid()),
                email,
                userType_code: userType,
                consultant_ID: consultantId,
                businessPartner_ID: bp ? bp.ID : null
            });

            user = await SELECT.one.from(Users).where({ ID: userId });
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
            businessPartnerId: user.businessPartner_ID || null,
            requiresSignUp: false,
            email: user.email,
            firstName: '',
            lastName: ''
        };
    });

    } // end if (Users)

    if (!Consultants) return;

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
