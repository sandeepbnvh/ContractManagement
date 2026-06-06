const cds = require('@sap/cds');
const crypto = require('crypto');

const JWT_SECRET = 'super-secret-contract-mgmt-key-2026';

function generateJWT(payload) {
    const header = { alg: "HS256", typ: "JWT" };
    const base64UrlEncode = (obj) => {
        return Buffer.from(JSON.stringify(obj)).toString('base64url');
    };
    const encodedHeader = base64UrlEncode(header);
    const encodedPayload = base64UrlEncode(payload);
    const signatureInput = `${encodedHeader}.${encodedPayload}`;
    const signature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(signatureInput)
        .digest('base64url');
    return `${signatureInput}.${signature}`;
}

function verifyJWT(token) {
    try {
        const parts = token.split('.');
        if (parts.length !== 3) return null;
        const [encodedHeader, encodedPayload, signature] = parts;
        const signatureInput = `${encodedHeader}.${encodedPayload}`;
        const expectedSignature = crypto
            .createHmac('sha256', JWT_SECRET)
            .update(signatureInput)
            .digest('base64url');
        if (signature !== expectedSignature) return null;
        const payloadStr = Buffer.from(encodedPayload, 'base64url').toString('utf8');
        return JSON.parse(payloadStr);
    } catch (e) {
        return null;
    }
}

module.exports = cds.service.impl(async function () {
    const { Consultants, Projects, ProjectAssignments, Timesheets, TimesheetHeaders, PurchaseOrders, Invoices, Users, Contracts, Notes, Attachments } = this.entities;

    // Helper to get or auto-register mock users in development
    async function getCurrentUser(currentUsername) {
        if (!currentUsername) return null;
        let user = await SELECT.one.from(Users).where({ username: currentUsername });
        if (!user && process.env.NODE_ENV !== 'production' && (currentUsername === 'alice' || currentUsername === 'mock' || currentUsername === 'authenticated')) {
            const userId = cds.utils.uuid();
            let consultantId = null;
            if (currentUsername !== 'alice') {
                consultantId = '11111111-1111-1111-1111-111111111111';
            }
            await INSERT.into(Users).entries({
                ID: userId,
                username: currentUsername,
                password: 'password',
                email: `${currentUsername}@example.com`,
                userType_code: currentUsername === 'alice' ? 'ADMIN' : 'CONSULTANT',
                consultant_ID: consultantId
            });
            user = await SELECT.one.from(Users).where({ username: currentUsername });
        }
        return user;
    }

    // Helper to calculate the next human-readable ID in a sequence (e.g. CONS101, PROJ101, etc.)
    async function getNextSequenceValue(entity, field, prefix) {
        // Query active records
        const activeRecords = await SELECT.from(entity).columns(field);
        // Query draft records if the entity has draft enablement
        let draftRecords = [];
        if (entity.drafts) {
            draftRecords = await SELECT.from(entity.drafts).columns(field);
        }
        const allVals = [...activeRecords, ...draftRecords]
            .map(r => r[field])
            .filter(v => typeof v === 'string' && v.startsWith(prefix));

        let maxNum = 100;
        for (const val of allVals) {
            const numPart = val.substring(prefix.length);
            const num = parseInt(numPart, 10);
            if (!isNaN(num) && num > maxNum) {
                maxNum = num;
            }
        }
        return `${prefix}${maxNum + 1}`;
    }

    const sequenceEntities = [
        { entity: Consultants, field: 'employeeId', prefix: 'CONS' },
        { entity: Projects, field: 'projectCode', prefix: 'PROJ' },
        { entity: TimesheetHeaders, field: 'timesheetNumber', prefix: 'TS' },
        { entity: Contracts, field: 'contractNumber', prefix: 'CON' },
        { entity: PurchaseOrders, field: 'poNumber', prefix: 'PO' },
        { entity: Invoices, field: 'invoiceNumber', prefix: 'INV' }
    ];

    for (const seq of sequenceEntities) {
        const targets = [seq.entity];
        if (seq.entity.drafts) targets.push(seq.entity.drafts);

        this.before(['CREATE', 'NEW'], targets, async (req) => {
            if (!req.data[seq.field]) {
                req.data[seq.field] = await getNextSequenceValue(seq.entity, seq.field, seq.prefix);
            }
        });
    }

    // Bearer Token Authentication Middleware
    this.before('*', async (req) => {
        const authHeader = req.req && req.req.headers && req.req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.substring(7);
            const decoded = verifyJWT(token);
            if (decoded) {
                req.user = new cds.User({
                    id: decoded.username,
                    roles: [decoded.userType]
                });
            } else {
                return req.error(401, 'Invalid session token.');
            }
        }
    });

    // --- Custom Action: register ---
    this.on('register', async (req) => {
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
    this.on('login', async (req) => {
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
    this.after('READ', 'Consultants', async (results, req) => {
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
    this.before(['CREATE', 'UPDATE', 'PATCH'], ['Consultants', 'Consultants.drafts'], async (req) => {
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
    });

    const parseTime = (timeStr) => {
        if (!timeStr) return null;
        const parts = timeStr.split(':').map(Number);
        if (parts.length >= 2 && !parts.some(isNaN)) {
            return parts[0] + parts[1] / 60 + (parts[2] || 0) / 3600;
        }
        return null;
    };

    this.before(['CREATE', 'UPDATE', 'PATCH'], ['Timesheets', 'Timesheets.drafts'], async (req) => {
        // Auto-calculate hours worked from startTime and endTime for drafts
        if (req.target.isDraft && (req.data.startTime !== undefined || req.data.endTime !== undefined)) {
            const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            let existingTs = null;
            if (targetId && (req.event === 'UPDATE' || req.event === 'PATCH')) {
                existingTs = await SELECT.one.from(Timesheets.drafts).where({ ID: targetId });
            }
            const start = req.data.startTime !== undefined ? req.data.startTime : (existingTs ? existingTs.startTime : null);
            const end = req.data.endTime !== undefined ? req.data.endTime : (existingTs ? existingTs.endTime : null);
            const startHrs = parseTime(start);
            const endHrs = parseTime(end);
            if (startHrs !== null && endHrs !== null) {
                let diff = endHrs - startHrs;
                if (diff < 0) diff += 24; // Handle shift past midnight
                req.data.hoursWorked = parseFloat(diff.toFixed(2));
            } else {
                req.data.hoursWorked = 0;
            }
        }

        // Resolve parent header draft to get consultant_ID and status_code
        const targetIdForStatus = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
        let headerId = req.data.header_ID;
        if (!headerId && (req.event === 'UPDATE' || req.event === 'PATCH') && targetIdForStatus) {
            const table = req.target.isDraft ? Timesheets.drafts : Timesheets;
            const existing = await SELECT.one.from(table).where({ ID: targetIdForStatus });
            if (existing) headerId = existing.header_ID;
        }

        let parentHeader = null;
        if (headerId) {
            if (TimesheetHeaders.drafts) {
                parentHeader = await SELECT.one.from(TimesheetHeaders.drafts).where({ ID: headerId });
            }
            if (!parentHeader) {
                parentHeader = await SELECT.one.from(TimesheetHeaders).where({ ID: headerId });
            }
        }

        if (parentHeader) {
            if (!req.data.consultant_ID) {
                req.data.consultant_ID = parentHeader.consultant_ID;
            }
            req.data.status_code = parentHeader.status_code;
        }

        const { consultant_ID, project_ID, date, hoursWorked } = req.data;

        // Validate hours worked (allow 0 for weekly draft prepopulation)
        if (hoursWorked !== undefined && hoursWorked !== null) {
            const hrs = parseFloat(hoursWorked);
            const limit = req.target.isDraft ? 0 : 0.001; // Allow 0 for drafts
            if (isNaN(hrs) || hrs < limit || hrs > 24) {
                return req.error(400, req.target.isDraft
                    ? 'Hours worked must be greater than or equal to 0 and cannot exceed 24 hours per day.'
                    : 'Hours worked must be greater than 0 and cannot exceed 24 hours per day.');
            }
        }

        // Fetch existing record details to support updates where only partial payload is sent
        let finalConsultantId = consultant_ID;
        let finalProjectId = project_ID;
        let finalDate = date;

        if ((req.event === 'UPDATE' || req.event === 'PATCH') && targetIdForStatus) {
            const table = req.target.isDraft ? Timesheets.drafts : Timesheets;
            const existing = await SELECT.one.from(table).where({ ID: targetIdForStatus });
            if (existing) {
                // If timesheet is already invoiced, block update (only for non-drafts)
                if (existing.invoice_ID && !req.target.isDraft) {
                    return req.error(400, 'Timesheet is already billed on an invoice and cannot be updated.');
                }
                if (!finalConsultantId) finalConsultantId = existing.consultant_ID;
                if (!finalProjectId) finalProjectId = existing.project_ID;
                if (!finalDate) finalDate = existing.date;
            }
        }

        // Only enforce mandatory fields on active save/creation, not during draft edit/create
        if (!req.target.isDraft) {
            if (!finalConsultantId) {
                return req.error(400, 'Consultant must be specified for a Timesheet.');
            }
            if (!finalProjectId) {
                return req.error(400, 'Project must be specified for a Timesheet.');
            }
            if (!finalDate) {
                return req.error(400, 'Date must be specified for a Timesheet.');
            }
        }

        // If we have consultant and project, run other validations (active or draft with values)
        if (finalConsultantId && finalProjectId) {
            // Check if Consultant exists and is active
            const consultant = await SELECT.one.from(Consultants).where({ ID: finalConsultantId });
            if (!consultant) {
                return req.error(404, `Consultant with ID ${finalConsultantId} not found.`);
            }
            if (consultant.status_code !== 'ACTIVE' && !req.target.isDraft) {
                return req.error(400, `Consultant is currently inactive.`);
            }

            // Check if Project exists
            const project = await SELECT.one.from(Projects).where({ ID: finalProjectId });
            if (!project) {
                return req.error(404, `Project with ID ${finalProjectId} not found.`);
            }

            // Verify Consultant is assigned to the Project
            const assignments = await SELECT.from(ProjectAssignments).where({
                consultant_ID: finalConsultantId,
                project_ID: finalProjectId
            });

            if ((!assignments || assignments.length === 0) && !req.target.isDraft) {
                return req.error(400, `Consultant is not assigned to project ${project.name || finalProjectId}.`);
            }

            // Verify Timesheet date falls within assignment date window (if assignment dates are set)
            if (finalDate && assignments && assignments.length > 0) {
                const matchingAssignment = assignments.find(assign => {
                    const startOk = !assign.startDate || finalDate >= assign.startDate;
                    const endOk = !assign.endDate || finalDate <= assign.endDate;
                    return startOk && endOk;
                });

                if (!matchingAssignment && !req.target.isDraft) {
                    return req.error(400, `Timesheet date ${finalDate} is outside the consultant's assignment window for project ${project.name}.`);
                }
            }

            // Verify project has an active Contract and timesheet date falls within its validity period
            const activeContracts = await SELECT.from(Contracts).where({
                project_ID: finalProjectId,
                status_code: 'ACTIVE'
            });

            if (activeContracts.length === 0 && !req.target.isDraft) {
                return req.error(400, `No active contracts found for project ${project.name || finalProjectId}.`);
            }

            if (finalDate && activeContracts.length > 0) {
                const validContract = activeContracts.find(c => {
                    const startOk = !c.startDate || finalDate >= c.startDate;
                    const endOk = !c.endDate || finalDate <= c.endDate;
                    return startOk && endOk;
                });

                if (!validContract && !req.target.isDraft) {
                    return req.error(400, `Timesheet date ${finalDate} falls outside the validity period of any active contract for project ${project.name}.`);
                }
            }
        }
    });

    // Prevent deletion of invoiced timesheets
    this.before('DELETE', 'Timesheets', async (req) => {
        const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
        if (targetId) {
            const existing = await SELECT.one.from(Timesheets).where({ ID: targetId });
            if (existing && existing.invoice_ID) {
                return req.error(400, 'Timesheet is already billed on an invoice and cannot be deleted.');
            }
        }
    });

    // Helper function to get 7 days of the week starting from Monday for a given date
    function getWeekDays(dateString) {
        const [year, month, day] = dateString.split('-').map(Number);
        const date = new Date(year, month - 1, day);
        const dayOfWeek = date.getDay(); // 0 is Sunday, 1 is Monday...
        const diff = date.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
        const monday = new Date(year, month - 1, diff);

        const days = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
            const yearStr = d.getFullYear();
            const monthStr = String(d.getMonth() + 1).padStart(2, '0');
            const dayStr = String(d.getDate()).padStart(2, '0');
            days.push(`${yearStr}-${monthStr}-${dayStr}`);
        }
        return days;
    }

    // Helper function to get all Mondays (representing weeks) falling under a selected month
    function getMondaysInMonth(year, month) {
        const mondays = [];
        const date = new Date(year, month - 1, 1);
        // Find first Monday
        while (date.getDay() !== 1) {
            date.setDate(date.getDate() + 1);
        }
        // Get all Mondays in the month
        while (date.getMonth() === month - 1) {
            const yearStr = date.getFullYear();
            const monthStr = String(date.getMonth() + 1).padStart(2, '0');
            const dayStr = String(date.getDate()).padStart(2, '0');
            mondays.push(`${yearStr}-${monthStr}-${dayStr}`);
            date.setDate(date.getDate() + 7);
        }
        return mondays;
    }

    // before UPDATE/PATCH handler for TimesheetHeaders (Draft Prepopulation and Defaulting)
    this.before(['UPDATE', 'PATCH'], ['TimesheetHeaders', 'TimesheetHeaders.drafts'], async (req) => {
        if (req.target.isDraft) {
            const draftId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

            // Read the existing draft from database to compute final merged state
            let existing = null;
            if (draftId) {
                existing = await SELECT.one.from(TimesheetHeaders.drafts).where({ ID: draftId });
            }

            // 1. If consultant_ID changed, default the billingType and clear month/week
            if (req.data.consultant_ID !== undefined) {
                if (req.data.consultant_ID) {
                    const consultant = await SELECT.one.from(Consultants).where({ ID: req.data.consultant_ID });
                    if (consultant) {
                        req.data.billingType = consultant.billingType;
                    } else {
                        req.data.billingType = null;
                    }
                } else {
                    req.data.billingType = null;
                }
                if (req.data.week === undefined) req.data.week = null;
                if (req.data.month === undefined) req.data.month = null;
                if (draftId) {
                    await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });
                }
            }

            // 1b. If billingType changed manually, clear month/week
            if (req.data.billingType !== undefined && req.data.consultant_ID === undefined) {
                if (req.data.week === undefined) req.data.week = null;
                if (req.data.month === undefined) req.data.month = null;
                if (draftId) {
                    await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });
                }
            }

            // 2. Prepopulate items only when month or week is manually selected/updated
            if ((req.data.month !== undefined && req.data.month !== null) || (req.data.week !== undefined && req.data.week !== null)) {
                const consultant_ID = req.data.consultant_ID !== undefined ? req.data.consultant_ID : (existing ? existing.consultant_ID : null);
                const billingType = req.data.billingType !== undefined ? req.data.billingType : (existing ? existing.billingType : null);
                const month = req.data.month !== undefined ? req.data.month : (existing ? existing.month : null);
                const week = req.data.week !== undefined ? req.data.week : (existing ? existing.week : null);

                if (draftId && consultant_ID && billingType) {
                    const draftUUID = existing ? existing.DraftAdministrativeData_DraftUUID : null;

                    // Clear existing draft items first
                    await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });

                    if (billingType === 'WEEKLY' && week) {
                        // WEEKLY: 7 rows prepopulated for the 7 days of the week (Monday to Sunday)
                        const days = getWeekDays(week);
                        const itemsToInsert = [];

                        // Find active project assignment for the consultant during this week to default the project
                        const assignment = await SELECT.one.from(ProjectAssignments).where({
                            consultant_ID,
                            startDate: { '<=': week },
                            endDate: { '>=': week }
                        });
                        const defaultProjectId = assignment ? assignment.project_ID : null;

                        for (const day of days) {
                            itemsToInsert.push({
                                ID: cds.utils.uuid(),
                                header_ID: draftId,
                                consultant_ID,
                                project_ID: defaultProjectId,
                                date: day,
                                hoursWorked: 0,
                                type_code: 'WEEKLY',
                                status_code: 'DRAFT',
                                description: `Weekly entry for ${day}`,
                                DraftAdministrativeData_DraftUUID: draftUUID
                            });
                        }
                        await INSERT.into(Timesheets.drafts).entries(itemsToInsert);
                    } else if (billingType === 'MONTHLY' && month) {
                        // MONTHLY: prepopulate all weeks falling under that month (Mondays of that month)
                        const [yearStr, monthStr] = month.split('-');
                        const year = parseInt(yearStr);
                        const monthNum = parseInt(monthStr);

                        if (!isNaN(year) && !isNaN(monthNum)) {
                            const mondays = getMondaysInMonth(year, monthNum);
                            const itemsToInsert = [];

                            // Default project from consultant's assignment
                            const assignment = await SELECT.one.from(ProjectAssignments).where({ consultant_ID });
                            const defaultProjectId = assignment ? assignment.project_ID : null;

                            for (const monday of mondays) {
                                itemsToInsert.push({
                                    ID: cds.utils.uuid(),
                                    header_ID: draftId,
                                    consultant_ID,
                                    project_ID: defaultProjectId,
                                    date: monday,
                                    hoursWorked: 0,
                                    type_code: 'MONTHLY',
                                    status_code: 'DRAFT',
                                    description: `Monthly entry - Week of ${monday}`,
                                    DraftAdministrativeData_DraftUUID: draftUUID
                                });
                            }
                            if (itemsToInsert.length > 0) {
                                await INSERT.into(Timesheets.drafts).entries(itemsToInsert);
                            }
                        }
                    } else if (billingType === 'HOURLY') {
                        // HOURLY: display blank table, do nothing (already cleared)
                    }
                }
            } else if ((req.data.month === null && req.data.month !== undefined) || (req.data.week === null && req.data.week !== undefined)) {
                // If explicitly cleared to null, delete all draft entries
                if (draftId) {
                    await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });
                }
            }
        }
    });

    // Propagate status from TimesheetHeaders to active Timesheet items when the header's status changes
    this.after(['CREATE', 'UPDATE'], TimesheetHeaders, async (data, req) => {
        if (!req.target.isDraft && data.status_code) {
            const headerId = data.ID || req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            await UPDATE(Timesheets)
                .set({ status_code: data.status_code })
                .where({ header_ID: headerId });
        }
    });

    // Validation before creating or updating Purchase Orders
    this.before(['CREATE', 'UPDATE'], 'PurchaseOrders', async (req) => {
        const { poType_code } = req.data;
        if (poType_code !== undefined) {
            if (poType_code !== 'PAYABLE' && poType_code !== 'RECEIVABLE') {
                return req.error(400, `Purchase Order type must be either 'PAYABLE' or 'RECEIVABLE'.`);
            }
        }
    });

    // Draft PATCH handler on Invoices to auto-populate Project and calculate Amount
    this.after('PATCH', 'Invoices', async (data, req) => {
        // We only process if contract_ID was modified in the draft
        if (req.target.isDraft && data.contract_ID !== undefined) {
            const draftId = data.ID || req.data.ID;

            // Clear any previously linked timesheets for this invoice draft
            await UPDATE(Timesheets)
                .set({ invoice_ID: null })
                .where({ invoice_ID: draftId });

            if (data.contract_ID) {
                // Fetch the contract and its associated project
                const contract = await SELECT.one.from(Contracts).where({ ID: data.contract_ID });
                if (contract && contract.project_ID) {
                    // Find all APPROVED timesheets for this project that are not yet invoiced
                    const eligibleTimesheets = await SELECT.from(Timesheets).where({
                        project_ID: contract.project_ID,
                        status_code: 'APPROVED',
                        invoice_ID: null
                    });

                    // Link eligible timesheets to this draft invoice
                    if (eligibleTimesheets.length > 0) {
                        await UPDATE(Timesheets)
                            .set({ invoice_ID: draftId })
                            .where({ ID: { in: eligibleTimesheets.map(t => t.ID) } });
                    }

                    // Get project assignments to calculate the rates
                    const assignments = await SELECT.from(ProjectAssignments).where({
                        project_ID: contract.project_ID
                    });

                    let totalAmount = 0;
                    for (const ts of eligibleTimesheets) {
                        const assign = assignments.find(a => a.consultant_ID === ts.consultant_ID);
                        const rate = assign ? parseFloat(assign.projectRate || 0) : 0;
                        totalAmount += parseFloat(ts.hoursWorked || 0) * rate;
                    }

                    // Update the draft invoice with the project, amount, and currency
                    await UPDATE(Invoices.drafts)
                        .set({
                            project_ID: contract.project_ID,
                            amount: totalAmount,
                            currency_code: contract.currency_code
                        })
                        .where({ ID: draftId });
                }
            } else {
                // Reset if contract was cleared
                await UPDATE(Invoices.drafts)
                    .set({
                        project_ID: null,
                        amount: 0,
                        currency_code: null
                    })
                    .where({ ID: draftId });
            }
        }
    });

    // Validation before activating/saving Invoices
    this.before(['CREATE', 'UPDATE'], 'Invoices', async (req) => {
        if (!req.target.isDraft) {
            const { contract_ID, amount } = req.data;
            if (!contract_ID) {
                return req.error(400, 'Invoice must have a contract.');
            }
            if (amount === undefined || amount <= 0) {
                return req.error(400, 'Invoice must contain at least one approved timesheet entry with a valid project assignment rate.');
            }

            const contract = await SELECT.one.from(Contracts).where({ ID: contract_ID });
            if (!contract) {
                return req.error(404, `Contract with ID ${contract_ID} not found.`);
            }

            const contractVal = parseFloat(contract.value || 0);
            const currentInvId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

            // Sum all other non-draft invoices for this contract
            const priorInvoices = await SELECT.from(Invoices).where({
                contract_ID,
                status_code: { '!=': 'DRAFT' },
                ID: { '!=': currentInvId }
            });

            const priorInvoicedSum = priorInvoices.reduce((sum, inv) => sum + parseFloat(inv.amount || 0), 0);
            const totalBilled = priorInvoicedSum + parseFloat(amount);

            if (totalBilled > contractVal) {
                return req.error(400, `Invoice amount (${amount}) plus prior invoiced amount (${priorInvoicedSum}) exceeds the Contract budget limit of ${contractVal}.`);
            }

            // Check against RECEIVABLE POs
            const pos = await SELECT.from(PurchaseOrders).where({
                contract_ID,
                poType_code: 'RECEIVABLE'
            });

            if (pos.length > 0) {
                const totalPOAmount = pos.reduce((sum, po) => sum + parseFloat(po.amount || 0), 0);
                if (totalBilled > totalPOAmount) {
                    return req.error(400, `Total billed amount (${totalBilled}) exceeds the total active Purchase Order limit of ${totalPOAmount} for this contract.`);
                }
            }
        }
    });

    // Notes and Attachments author/uploadedBy auto-filling
    this.before('CREATE', 'Notes', async (req) => {
        console.log("Notes CREATE req.user:", req.user);
        req.data.author = req.user ? req.user.id : 'anonymous';
    });

    this.before('CREATE', 'Attachments', async (req) => {
        req.data.uploadedBy = req.user ? req.user.id : 'anonymous';
    });

    // Admin-only User Management
    this.before(['CREATE', 'READ', 'UPDATE', 'DELETE'], 'Users', async (req) => {
        const currentUsername = req.user && req.user.id;
        if (!currentUsername) {
            return req.error(401, 'Unauthorized: Authentication required.');
        }

        const currentUser = await SELECT.one.from(Users).where({ username: currentUsername });
        if (!currentUser) {
            return req.error(403, 'Forbidden: User not found in database.');
        }

        const isAdmin = currentUser.userType_code === 'ADMIN';

        if (req.event === 'READ') {
            if (!isAdmin) {
                req.query.where({ username: currentUsername });
            }
        } else if (req.event === 'CREATE') {
            if (!isAdmin) {
                return req.error(403, 'Forbidden: Only administrators can create users directly.');
            }
        } else if (req.event === 'UPDATE') {
            if (!isAdmin) {
                const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
                if (targetId !== currentUser.ID) {
                    return req.error(403, 'Forbidden: You can only update your own user record.');
                }
                if (req.data.userType_code && req.data.userType_code !== currentUser.userType_code) {
                    return req.error(403, 'Forbidden: You cannot change your own user role.');
                }
            }
        } else if (req.event === 'DELETE') {
            if (!isAdmin) {
                return req.error(403, 'Forbidden: Only administrators can delete users.');
            }
        }
    });

    // Reset Password custom action
    this.on('resetPassword', async (req) => {
        const currentUsername = req.user && req.user.id;
        if (!currentUsername) {
            return req.error(401, 'Unauthorized: Authentication required.');
        }

        const currentUser = await SELECT.one.from(Users).where({ username: currentUsername });
        if (!currentUser || currentUser.userType_code !== 'ADMIN') {
            return req.error(403, 'Forbidden: Only administrators can reset user passwords.');
        }

        const { userId, newPassword } = req.data;
        if (!userId || !newPassword) {
            return req.error(400, 'User ID and new password are required.');
        }

        const targetUser = await SELECT.one.from(Users).where({ ID: userId });
        if (!targetUser) {
            return req.error(404, `User with ID ${userId} not found.`);
        }

        await UPDATE(Users)
            .set({ password: newPassword })
            .where({ ID: userId });

        return `Password for user '${targetUser.username}' has been successfully reset.`;
    });
});
