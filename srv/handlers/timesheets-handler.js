const cds = require('@sap/cds');

const parseTime = (timeStr) => {
    if (!timeStr) return null;
    const parts = timeStr.split(':').map(Number);
    if (parts.length >= 2 && !parts.some(isNaN)) {
        return parts[0] + parts[1] / 60 + (parts[2] || 0) / 3600;
    }
    return null;
};

// Helper: get Mon-Sun date strings for the week containing a given date
function getWeekDays(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    const dayOfWeek = date.getDay();
    const diff = date.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
    const monday = new Date(year, month - 1, diff);

    const days = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
        days.push([
            d.getFullYear(),
            String(d.getMonth() + 1).padStart(2, '0'),
            String(d.getDate()).padStart(2, '0')
        ].join('-'));
    }
    return days;
}

// Helper: get all Mondays in a given month
function getMondaysInMonth(year, month) {
    const mondays = [];
    const date = new Date(year, month - 1, 1);
    while (date.getDay() !== 1) date.setDate(date.getDate() + 1);
    while (date.getMonth() === month - 1) {
        mondays.push([
            date.getFullYear(),
            String(date.getMonth() + 1).padStart(2, '0'),
            String(date.getDate()).padStart(2, '0')
        ].join('-'));
        date.setDate(date.getDate() + 7);
    }
    return mondays;
}

function registerTimesheetsHandlers(srv) {
    const {
        Consultants,
        Projects,
        ProjectAssignments,
        Timesheets,
        TimesheetHeaders,
        CustomerContracts  // Validate timesheets against CustomerContracts (sell-side)
    } = srv.entities;

    // ─── Timesheet item validation ────────────────────────────────────────────
    const timesheetValidation = async (req) => {
        console.log('Timesheets before handler - event:', req.event, 'isDraft:', req.target.isDraft);

        // Auto-calculate hoursWorked from startTime / endTime in drafts
        if (req.target.isDraft && (req.data.startTime !== undefined || req.data.endTime !== undefined)) {
            const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            let existingTs = null;
            if (targetId && (req.event === 'UPDATE' || req.event === 'PATCH')) {
                existingTs = await SELECT.one.from(Timesheets.drafts).where({ ID: targetId });
            }
            const start = req.data.startTime !== undefined ? req.data.startTime : (existingTs ? existingTs.startTime : null);
            const end   = req.data.endTime   !== undefined ? req.data.endTime   : (existingTs ? existingTs.endTime   : null);
            const startHrs = parseTime(start);
            const endHrs   = parseTime(end);
            if (startHrs !== null && endHrs !== null) {
                let diff = endHrs - startHrs;
                if (diff < 0) diff += 24;
                req.data.hoursWorked = parseFloat(diff.toFixed(2));
            } else {
                req.data.hoursWorked = 0;
            }
        }

        // Resolve parent header to get consultant_ID and sync status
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
            if (!req.data.consultant_ID) req.data.consultant_ID = parentHeader.consultant_ID;
            req.data.status_code = parentHeader.status_code;
        }

        const { consultant_ID, project_ID, date, hoursWorked } = req.data;

        // Hours validation
        if (hoursWorked !== undefined && hoursWorked !== null) {
            const hrs = parseFloat(hoursWorked);
            const limit = req.target.isDraft ? 0 : 0.001;
            if (isNaN(hrs) || hrs < limit || hrs > 24) {
                return req.error(400, req.target.isDraft
                    ? 'Hours worked must be ≥ 0 and cannot exceed 24.'
                    : 'Hours worked must be > 0 and cannot exceed 24.');
            }
        }

        // Fill missing fields from existing record on UPDATE
        let finalConsultantId = consultant_ID;
        let finalProjectId    = project_ID;
        let finalDate         = date;

        if ((req.event === 'UPDATE' || req.event === 'PATCH') && targetIdForStatus) {
            const table = req.target.isDraft ? Timesheets.drafts : Timesheets;
            const existing = await SELECT.one.from(table).where({ ID: targetIdForStatus });
            if (existing) {
                // Block update if already customer-billed or vendor-settled (not allowed on active records)
                if (existing.customerInvoiceItem_ID && !req.target.isDraft) {
                    return req.error(400, 'Timesheet is already billed on a Customer Invoice and cannot be updated.');
                }
                if (existing.vendorInvoiceItem_ID && !req.target.isDraft) {
                    return req.error(400, 'Timesheet is already settled on a Vendor Invoice and cannot be updated.');
                }
                if (!finalConsultantId) finalConsultantId = existing.consultant_ID;
                if (!finalProjectId)    finalProjectId    = existing.project_ID;
                if (!finalDate)         finalDate         = existing.date;
            }
        }

        // Mandatory field enforcement on active save
        if (!req.target.isDraft) {
            if (!finalConsultantId) return req.error(400, 'Consultant must be specified for a Timesheet.');
            if (!finalProjectId)    return req.error(400, 'Project must be specified for a Timesheet.');
            if (!finalDate)         return req.error(400, 'Date must be specified for a Timesheet.');
        }

        // Deeper validations when both consultant and project are known
        if (finalConsultantId && finalProjectId) {
            const consultant = await SELECT.one.from(Consultants).where({ ID: finalConsultantId });
            if (!consultant) return req.error(404, `Consultant with ID ${finalConsultantId} not found.`);
            if (consultant.status_code !== 'ACTIVE' && !req.target.isDraft) {
                return req.error(400, 'Consultant is currently inactive.');
            }

            const project = await SELECT.one.from(Projects).where({ ID: finalProjectId });
            if (!project) return req.error(404, `Project with ID ${finalProjectId} not found.`);

            // Check consultant is assigned to the project
            const assignments = await SELECT.from(ProjectAssignments).where({
                consultant_ID: finalConsultantId,
                project_ID: finalProjectId
            });
            if ((!assignments || assignments.length === 0) && !req.target.isDraft) {
                return req.error(400, `Consultant is not assigned to project '${project.name || finalProjectId}'.`);
            }

            // Verify timesheet date falls within assignment window
            if (finalDate && assignments && assignments.length > 0) {
                const matchingAssignment = assignments.find(a => {
                    return (!a.startDate || finalDate >= a.startDate) &&
                           (!a.endDate   || finalDate <= a.endDate);
                });
                if (!matchingAssignment && !req.target.isDraft) {
                    return req.error(400, `Timesheet date ${finalDate} is outside the consultant's assignment window for project '${project.name}'.`);
                }
            }

            // Verify project has an active CustomerContract covering the date
            const activeContracts = await SELECT.from(CustomerContracts).where({
                project_ID: finalProjectId,
                status_code: 'ACTIVE'
            });
            if (activeContracts.length === 0 && !req.target.isDraft) {
                return req.error(400, `No active Customer Contract found for project '${project.name || finalProjectId}'.`);
            }
            if (finalDate && activeContracts.length > 0) {
                const validContract = activeContracts.find(c =>
                    (!c.startDate || finalDate >= c.startDate) &&
                    (!c.endDate   || finalDate <= c.endDate)
                );
                if (!validContract && !req.target.isDraft) {
                    return req.error(400, `Timesheet date ${finalDate} falls outside the validity period of any active Customer Contract for project '${project.name}'.`);
                }
            }
        }
    };

    srv.before(['CREATE', 'UPDATE', 'PATCH'], Timesheets, timesheetValidation);
    srv.before(['CREATE', 'UPDATE', 'PATCH'], 'Timesheets.drafts', timesheetValidation);

    // Prevent deletion of customer-billed or vendor-settled timesheets
    srv.before('DELETE', Timesheets, async (req) => {
        const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
        if (targetId) {
            const existing = await SELECT.one.from(Timesheets).where({ ID: targetId });
            if (existing) {
                if (existing.customerInvoiceItem_ID) {
                    return req.error(400, 'Timesheet is already billed on a Customer Invoice and cannot be deleted.');
                }
                if (existing.vendorInvoiceItem_ID) {
                    return req.error(400, 'Timesheet is already settled on a Vendor Invoice and cannot be deleted.');
                }
            }
        }
    });

    // ─── TimesheetHeader draft prepopulation ─────────────────────────────────
    const timesheetHeaderPrepopulation = async (req) => {
        if (!req.target.isDraft) return;
        const draftId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

        let existing = null;
        if (draftId) {
            existing = await SELECT.one.from(TimesheetHeaders.drafts).where({ ID: draftId });
        }

        // If consultant_ID changed: default billingType, clear date selections, purge items
        if (req.data.consultant_ID !== undefined) {
            if (req.data.consultant_ID) {
                const consultant = await SELECT.one.from(Consultants).where({ ID: req.data.consultant_ID });
                req.data.billingType = consultant ? consultant.billingType : null;
            } else {
                req.data.billingType = null;
            }
            if (req.data.week  === undefined) req.data.week  = null;
            if (req.data.month === undefined) req.data.month = null;
            if (draftId) await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });
        }

        // If billingType changed manually: clear date selections and items
        if (req.data.billingType !== undefined && req.data.consultant_ID === undefined) {
            if (req.data.week  === undefined) req.data.week  = null;
            if (req.data.month === undefined) req.data.month = null;
            if (draftId) await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });
        }

        // Prepopulate items when month or week is selected
        const monthChanged = req.data.month !== undefined && req.data.month !== null;
        const weekChanged  = req.data.week  !== undefined && req.data.week  !== null;

        if (monthChanged || weekChanged) {
            const consultant_ID = req.data.consultant_ID !== undefined ? req.data.consultant_ID : (existing ? existing.consultant_ID : null);
            const billingType   = req.data.billingType   !== undefined ? req.data.billingType   : (existing ? existing.billingType   : null);
            const month         = req.data.month         !== undefined ? req.data.month         : (existing ? existing.month         : null);
            const week          = req.data.week          !== undefined ? req.data.week          : (existing ? existing.week          : null);

            if (draftId && consultant_ID && billingType) {
                const draftUUID = existing ? existing.DraftAdministrativeData_DraftUUID : null;
                await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });

                if (billingType === 'WEEKLY' && week) {
                    const days = getWeekDays(week);
                    const assignment = await SELECT.one.from(ProjectAssignments).where({
                        consultant_ID,
                        startDate: { '<=': week },
                        endDate:   { '>=': week }
                    });
                    const defaultProjectId = assignment ? assignment.project_ID : null;

                    await INSERT.into(Timesheets.drafts).entries(
                        days.map(day => ({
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
                        }))
                    );
                } else if (billingType === 'MONTHLY' && month) {
                    const [yearStr, monthStr] = month.split('-');
                    const year     = parseInt(yearStr);
                    const monthNum = parseInt(monthStr);

                    if (!isNaN(year) && !isNaN(monthNum)) {
                        const mondays = getMondaysInMonth(year, monthNum);
                        const assignment = await SELECT.one.from(ProjectAssignments).where({ consultant_ID });
                        const defaultProjectId = assignment ? assignment.project_ID : null;

                        if (mondays.length > 0) {
                            await INSERT.into(Timesheets.drafts).entries(
                                mondays.map(monday => ({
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
                                }))
                            );
                        }
                    }
                }
                // HOURLY: no pre-population; user enters items manually
            }
        } else if (
            (req.data.month === null && req.data.month !== undefined) ||
            (req.data.week  === null && req.data.week  !== undefined)
        ) {
            if (draftId) await DELETE.from(Timesheets.drafts).where({ header_ID: draftId });
        }
    };

    srv.before(['UPDATE', 'PATCH'], TimesheetHeaders, timesheetHeaderPrepopulation);
    srv.before(['UPDATE', 'PATCH'], 'TimesheetHeaders.drafts', timesheetHeaderPrepopulation);

    // ─── SAVE validation for TimesheetHeaders ────────────────────────────────
    srv.before('SAVE', TimesheetHeaders, async (req) => {
        const header = req.data;
        if (!header || !header.items) return;

        for (const item of header.items) {
            if (!item.consultant_ID) item.consultant_ID = header.consultant_ID;
            if (!item.consultant_ID) return req.error(400, 'Consultant must be specified for a Timesheet.');
            if (!item.project_ID)    return req.error(400, 'Project must be specified for a Timesheet.');
            if (!item.date)          return req.error(400, 'Date must be specified for a Timesheet.');

            if (item.hoursWorked !== undefined && item.hoursWorked !== null) {
                const hrs = parseFloat(item.hoursWorked);
                if (isNaN(hrs) || hrs <= 0 || hrs > 24) {
                    return req.error(400, 'Hours worked must be > 0 and ≤ 24.');
                }
            }

            const consultant = await SELECT.one.from(Consultants).where({ ID: item.consultant_ID });
            if (!consultant) return req.error(404, `Consultant ${item.consultant_ID} not found.`);
            if (consultant.status_code !== 'ACTIVE') return req.error(400, 'Consultant is currently inactive.');

            const project = await SELECT.one.from(Projects).where({ ID: item.project_ID });
            if (!project) return req.error(404, `Project ${item.project_ID} not found.`);

            const assignments = await SELECT.from(ProjectAssignments).where({
                consultant_ID: item.consultant_ID,
                project_ID: item.project_ID
            });
            if (!assignments || assignments.length === 0) {
                return req.error(400, `Consultant is not assigned to project '${project.name || item.project_ID}'.`);
            }

            if (item.date && assignments.length > 0) {
                const matchingAssignment = assignments.find(a =>
                    (!a.startDate || item.date >= a.startDate) &&
                    (!a.endDate   || item.date <= a.endDate)
                );
                if (!matchingAssignment) {
                    return req.error(400, `Timesheet date ${item.date} is outside the consultant's assignment window.`);
                }
            }

            const activeContracts = await SELECT.from(CustomerContracts).where({
                project_ID: item.project_ID,
                status_code: 'ACTIVE'
            });
            if (activeContracts.length === 0) {
                return req.error(400, `No active Customer Contract found for project '${project.name || item.project_ID}'.`);
            }
            if (item.date && activeContracts.length > 0) {
                const validContract = activeContracts.find(c =>
                    (!c.startDate || item.date >= c.startDate) &&
                    (!c.endDate   || item.date <= c.endDate)
                );
                if (!validContract) {
                    return req.error(400, `Timesheet date ${item.date} falls outside any active Customer Contract for project '${project.name}'.`);
                }
            }
        }
    });

    // ─── Propagate header status to items ────────────────────────────────────
    srv.after(['CREATE', 'UPDATE'], TimesheetHeaders, async (data, req) => {
        if (!req.target.isDraft && data.status_code) {
            const headerId = data.ID || req.data.ID ||
                (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            await UPDATE(Timesheets)
                .set({ status_code: data.status_code })
                .where({ header_ID: headerId });
        }
    });
}

module.exports = { registerTimesheetsHandlers };
