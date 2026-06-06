const cds = require('@sap/cds');

const parseTime = (timeStr) => {
    if (!timeStr) return null;
    const parts = timeStr.split(':').map(Number);
    if (parts.length >= 2 && !parts.some(isNaN)) {
        return parts[0] + parts[1] / 60 + (parts[2] || 0) / 3600;
    }
    return null;
};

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

function registerTimesheetsHandlers(srv) {
    const { Consultants, Projects, ProjectAssignments, Timesheets, TimesheetHeaders, Contracts } = srv.entities;

    const timesheetValidation = async (req) => {
        console.log("Timesheets before handler - event:", req.event, "isDraft:", req.target.isDraft, "data:", req.data);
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
    };
    srv.before(['CREATE', 'UPDATE', 'PATCH'], 'Timesheets', timesheetValidation);
    srv.before(['CREATE', 'UPDATE', 'PATCH'], 'Timesheets.drafts', timesheetValidation);

    // Prevent deletion of invoiced timesheets
    srv.before('DELETE', 'Timesheets', async (req) => {
        const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
        if (targetId) {
            const existing = await SELECT.one.from(Timesheets).where({ ID: targetId });
            if (existing && existing.invoice_ID) {
                return req.error(400, 'Timesheet is already billed on an invoice and cannot be deleted.');
            }
        }
    });

    // before UPDATE/PATCH handler for TimesheetHeaders (Draft Prepopulation and Defaulting)
    const timesheetHeaderPrepopulation = async (req) => {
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
    };
    srv.before(['UPDATE', 'PATCH'], 'TimesheetHeaders', timesheetHeaderPrepopulation);
    srv.before(['UPDATE', 'PATCH'], 'TimesheetHeaders.drafts', timesheetHeaderPrepopulation);

    srv.before('SAVE', 'TimesheetHeaders', async (req) => {
        const header = req.data;
        if (header && header.items) {
            for (const item of header.items) {
                // Populate/verify consultant_ID
                if (!item.consultant_ID) {
                    item.consultant_ID = header.consultant_ID;
                }

                // Enforce mandatory fields on active save/creation
                if (!item.consultant_ID) {
                    return req.error(400, 'Consultant must be specified for a Timesheet.');
                }
                if (!item.project_ID) {
                    return req.error(400, 'Project must be specified for a Timesheet.');
                }
                if (!item.date) {
                    return req.error(400, 'Date must be specified for a Timesheet.');
                }

                // Validate hours worked
                if (item.hoursWorked !== undefined && item.hoursWorked !== null) {
                    const hrs = parseFloat(item.hoursWorked);
                    if (isNaN(hrs) || hrs <= 0 || hrs > 24) {
                        return req.error(400, 'Hours worked must be greater than 0 and cannot exceed 24 hours per day.');
                    }
                }

                // Verify Consultant assignment and Contract
                const consultant = await SELECT.one.from(Consultants).where({ ID: item.consultant_ID });
                if (!consultant) {
                    return req.error(404, `Consultant with ID ${item.consultant_ID} not found.`);
                }
                if (consultant.status_code !== 'ACTIVE') {
                    return req.error(400, `Consultant is currently inactive.`);
                }

                const project = await SELECT.one.from(Projects).where({ ID: item.project_ID });
                if (!project) {
                    return req.error(404, `Project with ID ${item.project_ID} not found.`);
                }

                const assignments = await SELECT.from(ProjectAssignments).where({
                    consultant_ID: item.consultant_ID,
                    project_ID: item.project_ID
                });

                if (!assignments || assignments.length === 0) {
                    return req.error(400, `Consultant is not assigned to project ${project.name || item.project_ID}.`);
                }

                if (item.date && assignments.length > 0) {
                    const matchingAssignment = assignments.find(assign => {
                        const startOk = !assign.startDate || item.date >= assign.startDate;
                        const endOk = !assign.endDate || item.date <= assign.endDate;
                        return startOk && endOk;
                    });
                    if (!matchingAssignment) {
                        return req.error(400, `Timesheet date ${item.date} is outside the consultant's assignment window for project ${project.name}.`);
                    }
                }

                const activeContracts = await SELECT.from(Contracts).where({
                    project_ID: item.project_ID,
                    status_code: 'ACTIVE'
                });

                if (activeContracts.length === 0) {
                    return req.error(400, `No active contracts found for project ${project.name || item.project_ID}.`);
                }

                if (item.date && activeContracts.length > 0) {
                    const validContract = activeContracts.find(c => {
                        const startOk = !c.startDate || item.date >= c.startDate;
                        const endOk = !c.endDate || item.date <= c.endDate;
                        return startOk && endOk;
                    });
                    if (!validContract) {
                        return req.error(400, `Timesheet date ${item.date} falls outside the validity period of any active contract for project ${project.name}.`);
                    }
                }
            }
        }
    });

    // Propagate status from TimesheetHeaders to active Timesheet items when the header's status changes
    srv.after(['CREATE', 'UPDATE'], TimesheetHeaders, async (data, req) => {
        if (!req.target.isDraft && data.status_code) {
            const headerId = data.ID || req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            await UPDATE(Timesheets)
                .set({ status_code: data.status_code })
                .where({ header_ID: headerId });
        }
    });
}

module.exports = {
    registerTimesheetsHandlers
};
