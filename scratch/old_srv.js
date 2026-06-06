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

module.exports = cds.service.impl(async function() {
    const { Consultants, Projects, ProjectAssignments, Timesheets, PurchaseOrders, Invoices, Users, Contracts, Notes, Attachments } = this.entities;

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
        if (userType === 'CONSULTANT') {
            if (!firstName || !lastName) {
                return req.error(400, 'First Name and Last Name are required when registering as a Consultant.');
            }

            consultantId = cds.utils.uuid();
            await INSERT.into(Consultants).entries({
                ID: consultantId,
                firstName,
                lastName,
                fullName: `${firstName} ${lastName}`.trim(),
                email,
                status_code: 'ACTIVE',
                employeeId: 'EMP' + Math.floor(1000 + Math.random() * 9000) // Autogenerate employee ID
            });
        }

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
    this.before(['CREATE', 'UPDATE'], 'Consultants', async (req) => {
        const { firstName, lastName } = req.data;
        if (firstName !== undefined || lastName !== undefined) {
            let fName = firstName;
            let lName = lastName;
            const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            if (req.event === 'UPDATE' && targetId) {
                const existing = await SELECT.one.from(Consultants).where({ ID: targetId });
                if (existing) {
                    if (fName === undefined) fName = existing.firstName;
                    if (lName === undefined) lName = existing.lastName;
                }
            }
            req.data.fullName = `${fName || ''} ${lName || ''}`.trim();
        }
    });

    // Validation before creating or updating Timesheets
    this.before(['CREATE', 'UPDATE'], 'Timesheets', async (req) => {
        const { consultant_ID, project_ID, date, hoursWorked } = req.data;

        // Validate hours worked
        if (hoursWorked !== undefined) {
            const hrs = parseFloat(hoursWorked);
            if (isNaN(hrs) || hrs <= 0 || hrs > 24) {
                return req.error(400, 'Hours worked must be greater than 0 and cannot exceed 24 hours per day.');
            }
        }

        // Fetch existing record details to support updates where only partial payload is sent
        let finalConsultantId = consultant_ID;
        let finalProjectId = project_ID;
        let finalDate = date;

        const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
        if (req.event === 'UPDATE' && targetId) {
            const existing = await SELECT.one.from(Timesheets).where({ ID: targetId });
            if (existing) {
                // If timesheet is already invoiced, block update
                if (existing.invoice_ID) {
                    return req.error(400, 'Timesheet is already billed on an invoice and cannot be updated.');
                }
                if (!finalConsultantId) finalConsultantId = existing.consultant_ID;
                if (!finalProjectId) finalProjectId = existing.project_ID;
                if (!finalDate) finalDate = existing.date;
            }
        }

        if (!finalConsultantId) {
            return req.error(400, 'Consultant must be specified for a Timesheet.');
        }
        if (!finalProjectId) {
            return req.error(400, 'Project must be specified for a Timesheet.');
        }

        // Check if Consultant exists and is active
        const consultant = await SELECT.one.from(Consultants).where({ ID: finalConsultantId });
        if (!consultant) {
            return req.error(404, `Consultant with ID ${finalConsultantId} not found.`);
        }
        if (consultant.status_code !== 'ACTIVE') {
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

        if (!assignments || assignments.length === 0) {
            return req.error(400, `Consultant is not assigned to project ${project.name || finalProjectId}.`);
        }

        // Verify Timesheet date falls within assignment date window (if assignment dates are set)
        if (finalDate) {
            const matchingAssignment = assignments.find(assign => {
                const startOk = !assign.startDate || finalDate >= assign.startDate;
                const endOk = !assign.endDate || finalDate <= assign.endDate;
                return startOk && endOk;
            });

            if (!matchingAssignment) {
                return req.error(400, `Timesheet date ${finalDate} is outside the consultant's assignment window for project ${project.name}.`);
            }
        }

        // Verify project has an active Contract and timesheet date falls within its validity period
        const activeContracts = await SELECT.from(Contracts).where({
            project_ID: finalProjectId,
            status_code: 'ACTIVE'
        });

        if (activeContracts.length === 0) {
            return req.error(400, `No active contracts found for project ${project.name || finalProjectId}.`);
        }

        if (finalDate) {
            const validContract = activeContracts.find(c => {
                const startOk = !c.startDate || finalDate >= c.startDate;
                const endOk = !c.endDate || finalDate <= c.endDate;
                return startOk && endOk;
            });

            if (!validContract) {
                return req.error(400, `Timesheet date ${finalDate} falls outside the validity period of any active contract for project ${project.name}.`);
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
