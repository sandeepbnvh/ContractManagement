const cds = require('@sap/cds');
const { getNextSequenceValue } = require('./sequence-helper');
const { generateJWT } = require('./auth-helper');

function registerConsultantsHandlers(srv) {
    const { Consultants, Users } = srv.entities;

    // --- Custom Action: register ---
    srv.on('register', async (req) => {
        const { username, password, email, userType, firstName, lastName } = req.data;

        if (!username || !password || !email || !userType) {
            return req.error(400, 'Username, Password, Email, and User Type are required.');
        }

        // Validate user type
        if (userType !== 'CONSULTANT' && userType !== 'VENDOR' && userType !== 'CUSTOMER' && userType !== 'ADMIN') {
            return req.error(400, `Invalid User Type. Must be 'CONSULTANT', 'VENDOR', 'CUSTOMER', or 'ADMIN'.`);
        }

        // Check if username already exists
        const existingUser = await SELECT.one.from(Users).where({ username });
        if (existingUser) {
            return req.error(400, `Username '${username}' is already taken.`);
        }

        const userId = cds.utils.uuid();
        let consultantId = null;

        // If user is registering as a Consultant, automatically create the Consultant record
        const nextEmpId = await getNextSequenceValue(Consultants, 'employeeId', 'CONS');
        consultantId = cds.utils.uuid();
        await INSERT.into(Consultants).entries({
            ID: consultantId,
            firstName,
            lastName,
            fullName: `${nextEmpId} - ${firstName} ${lastName}`.trim(),
            email,
            status_code: 'ACTIVE',
            employeeId: nextEmpId,
            billingType: 'HOURLY'
        });

        // Create the User record
        await INSERT.into(Users).entries({
            ID: userId,
            username,
            password, // Plain text for dev/testing simplicity
            email,
            userType_code: userType,
            consultant_ID: consultantId
        });

        // Return the created user
        return await SELECT.one.from(Users).where({ ID: userId });
    });

    // --- Custom Action: login ---
    srv.on('login', async (req) => {
        const { username, password } = req.data;

        if (!username || !password) {
            return req.error(400, 'Username and Password are required.');
        }

        const user = await SELECT.one.from(Users).where({ username, password });
        if (!user) {
            return req.error(401, 'Invalid username or password.');
        }

        const token = generateJWT({
            username: user.username,
            userType: user.userType_code,
            consultantId: user.consultant_ID
        });

        return {
            token: token,
            userType: user.userType_code,
            username: user.username,
            consultantId: user.consultant_ID
        };
    });

    // --- Data Privacy: Redact Consultant Payment Information ---
    srv.after('READ', 'Consultants', async (results, req) => {
        // Find current authenticated user (mapped in mock auth as req.user.id)
        const currentUsername = req.user && req.user.id;
        let authorizedConsultantId = null;
        let isAdmin = false;

        if (currentUsername) {
            const user = await SELECT.one.from(Users).where({ username: currentUsername });
            if (user) {
                if (user.userType_code === 'ADMIN') {
                    isAdmin = true;
                } else if (user.userType_code === 'CONSULTANT') {
                    authorizedConsultantId = user.consultant_ID;
                }
            }
        }

        // If reading a list or single object, redact payment details if unauthorized
        const items = Array.isArray(results) ? results : [results];
        for (const item of items) {
            if (item) {
                // Redact details if requester is not Admin AND is not the owner Consultant
                if (!isAdmin && item.ID !== authorizedConsultantId) {
                    item.bankName = null;
                    item.bankAccountNumber = null;
                    item.bankRoutingNumber = null;
                    item.swiftCode = null;
                }
            }
        }
    });

    // Automatically calculate and maintain fullName for Consultants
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
                    empId = await getNextSequenceValue(Consultants, 'employeeId', 'CONS');
                    req.data.employeeId = empId;
                }
            }
            req.data.fullName = `${empId ? empId + ' - ' : ''}${fName || ''} ${lName || ''}`.trim();
        }
    };
    srv.before(['CREATE', 'UPDATE', 'PATCH'], 'Consultants', calculateFullName);
    srv.before(['CREATE', 'UPDATE', 'PATCH'], 'Consultants.drafts', calculateFullName);
}

module.exports = {
    registerConsultantsHandlers
};
