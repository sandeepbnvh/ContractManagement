const cds = require('@sap/cds');
const { transitionStatus } = require('./workflow-helper');

const parseTime = (timeStr) => {
    if (!timeStr) return null;
    const parts = timeStr.split(':').map(Number);
    if (parts.length >= 2 && !parts.some(isNaN)) {
        return parts[0] + parts[1] / 60 + (parts[2] || 0) / 3600;
    }
};

function registerTimesheetsHandlers(srv) {
    const { TimesheetHeaders, Timesheets } = srv.entities;
    const { Consultants, Projects, ProjectAssignments, CustomerContracts } = cds.entities('contractmanagement');

    // ─── TimesheetHeader draft prepopulation ─────────────────────────────────
    const timesheetHeaderPrepopulation = async (req) => {
        if (!req.target.isDraft) return;

        // If consultant_ID changed: default billingType
        if (req.data.consultant_ID) {
            const consultant = await SELECT.one.from(Consultants).where({ ID: req.data.consultant_ID });
            req.data.billingType = consultant ? consultant.billingType : null;
        }
    };

    srv.before(['UPDATE', 'PATCH'], TimesheetHeaders, timesheetHeaderPrepopulation);
    if (TimesheetHeaders.drafts) {
        srv.before(['UPDATE', 'PATCH'], 'TimesheetHeaders.drafts', timesheetHeaderPrepopulation);
    }

    // ─── Workflow Guard: Force DRAFT on create & Admin-only Approve/Reject ───
    const enforceStatusWorkflow = async (req) => {
        if (req.event === 'CREATE') {
            req.data.status_code = 'DRAFT';
            return;
        }
        const newStatus = req.data?.status_code;
        if (newStatus && ['APPROVED', 'REJECTED'].includes(newStatus)) {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, `Forbidden: Only Administrators can set timesheet status to '${newStatus}'.`);
            }
        }
    };
    srv.before(['CREATE', 'UPDATE', 'PATCH'], TimesheetHeaders, enforceStatusWorkflow);

    // ─── SAVE validation for TimesheetHeaders ────────────────────────────────
    srv.before('SAVE', TimesheetHeaders, async (req) => {
        const header = req.data;
        if (!header || !header.items) return;

        for (const item of header.items) {
            if (!item.consultant_ID) item.consultant_ID = header.consultant_ID;
            if (!item.consultant_ID) return req.error(400, 'Consultant must be specified for a Timesheet.');
            if (!item.project_ID)    return req.error(400, 'Project must be specified for a Timesheet.');
            if (!item.date)          return req.error(400, 'Date must be specified for a Timesheet.');

            // Auto-compute hoursWorked from startTime/endTime when omitted or 0
            if ((item.hoursWorked === undefined || item.hoursWorked === null || Number(item.hoursWorked) === 0)
                && item.startTime && item.endTime) {
                const startH = parseTime(item.startTime);
                const endH = parseTime(item.endTime);
                if (startH !== null && endH !== null && endH > startH) {
                    item.hoursWorked = Number((endH - startH).toFixed(2));
                }
            }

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

    // ─── Non-Admin Edit/Delete Lock: only DRAFT or REJECTED timesheets ───────
    const EDITABLE_TS_STATUSES = new Set(['DRAFT', 'REJECTED']);
    srv.before(['UPDATE', 'PATCH', 'DELETE'], TimesheetHeaders, async (req) => {
        if (req.user && req.user.is('Admin')) return;
        const headerId = req.data?.ID || (req.params?.[0]?.ID || req.params?.[0]);
        if (!headerId) return;
        const hdr = await SELECT.one.from(TimesheetHeaders).columns('ID', 'status_code').where({ ID: headerId });
        if (hdr && !EDITABLE_TS_STATUSES.has(hdr.status_code)) {
            return req.reject(403, `Forbidden: Timesheet is '${hdr.status_code}'. Only DRAFT or REJECTED timesheets can be modified or deleted.`);
        }
    });

    srv.before(['CREATE', 'UPDATE', 'PATCH', 'DELETE'], Timesheets, async (req) => {
        if (req.user && req.user.is('Admin')) return;
        if (req.event === 'CREATE') {
            if (req.data?.hoursWorked !== undefined && req.data?.hoursWorked !== null) {
                const h = Number(req.data.hoursWorked);
                if (!Number.isFinite(h) || h <= 0 || h > 24) {
                    return req.error(400, 'hoursWorked must be greater than 0 and at most 24.');
                }
            }
            const parentId = req.data?.header_ID;
            if (parentId) {
                const hdr = await SELECT.one.from(TimesheetHeaders).columns('ID', 'status_code').where({ ID: parentId });
                if (hdr && !EDITABLE_TS_STATUSES.has(hdr.status_code)) {
                    return req.reject(403, `Forbidden: Cannot add entries to a '${hdr.status_code}' timesheet.`);
                }
            }
            return;
        }
        if (req.data?.hoursWorked !== undefined && req.data?.hoursWorked !== null) {
            const h = Number(req.data.hoursWorked);
            if (!Number.isFinite(h) || h <= 0 || h > 24) {
                return req.error(400, 'hoursWorked must be greater than 0 and at most 24.');
            }
        }
        const targetId = req.data?.ID || (req.params?.[0]?.ID || req.params?.[0]);
        if (!targetId) return;
        const existing = await SELECT.one.from(Timesheets).columns('ID', 'status_code', 'header_ID').where({ ID: targetId });
        if (!existing) return;
        if (!EDITABLE_TS_STATUSES.has(existing.status_code)) {
            return req.reject(403, `Forbidden: Timesheet entry is '${existing.status_code}'. Only DRAFT or REJECTED entries can be modified or deleted.`);
        }
        if (existing.header_ID) {
            const hdr = await SELECT.one.from(TimesheetHeaders).columns('ID', 'status_code').where({ ID: existing.header_ID });
            if (hdr && !EDITABLE_TS_STATUSES.has(hdr.status_code)) {
                return req.reject(403, `Forbidden: Timesheet header is '${hdr.status_code}'. Only DRAFT or REJECTED entries can be modified or deleted.`);
            }
        }
    });

    // ─── Billing Lock: Prevent editing or deleting already-billed timesheets ─
    const preventBilledTimesheetMutation = async (req) => {
        if (req.data?.hoursWorked !== undefined && req.data?.hoursWorked !== null) {
            const h = Number(req.data.hoursWorked);
            if (!Number.isFinite(h) || h <= 0 || h > 24) {
                return req.error(400, 'hoursWorked must be greater than 0 and at most 24.');
            }
        }
        const targetId = req.data?.ID || (req.params?.[0]?.ID || req.params?.[0]);
        if (!targetId) return;

        const existing = await SELECT.one.from(Timesheets).where({ ID: targetId });
        if (existing && (existing.customerInvoiceItem_ID || existing.vendorInvoiceItem_ID)) {
            return req.reject(409, 'Conflict: Billed timesheets cannot be modified or deleted.');
        }
    };
    srv.before(['UPDATE', 'PATCH', 'DELETE'], Timesheets, preventBilledTimesheetMutation);

    srv.before('DELETE', TimesheetHeaders, async (req) => {
        const headerId = req.data?.ID || (req.params?.[0]?.ID || req.params?.[0]);
        if (!headerId) return;

        const billedItem = await SELECT.one.from(Timesheets).where({
            header_ID: headerId
        }).and('customerInvoiceItem_ID is not null or vendorInvoiceItem_ID is not null');

        if (billedItem) {
            return req.reject(409, 'Conflict: Cannot delete a timesheet header containing already-billed timesheets.');
        }
    });

    // ─── Workflow Actions: submit, approve, rejectTimesheet ──────────────────
    const dbEntities = cds.entities('contractmanagement');
    const getBoundHeaderId = (req) => {
        const p = req.params && req.params[0];
        return (p && (p.ID || p)) || req.data?.ID;
    };

    srv.on('submit', TimesheetHeaders, async (req) => {
        const id = getBoundHeaderId(req);
        if (!id) return req.error(400, 'Timesheet header ID is required.');
        const hdr = await SELECT.one.from(TimesheetHeaders).where({ ID: id });
        if (!hdr) return req.reject(404, 'Timesheet header not found.');

        const isAdmin = req.user && req.user.is('Admin');
        const myConsId = req.user && req.user.attr && req.user.attr.consultantId;
        if (!isAdmin && (!myConsId || hdr.consultant_ID !== myConsId)) {
            return req.reject(403, 'Only the owning consultant or an Administrator can submit this timesheet.');
        }
        const updated = await transitionStatus({
            req,
            dbEntity: dbEntities.TimesheetHeaders,
            entityName: 'TimesheetHeaders',
            id,
            allowedFrom: ['DRAFT', 'REJECTED'],
            toStatus: 'SUBMITTED',
            allowedRoles: ['Admin', 'Consultant'],
            reason: req.data?.reason || 'Submitted for approval'
        });
        if (updated && updated.status_code === 'SUBMITTED') {
            await UPDATE(Timesheets).set({ status_code: 'SUBMITTED' }).where({ header_ID: id });
        }
        return updated;
    });

    srv.on('approve', TimesheetHeaders, async (req) => {
        const id = getBoundHeaderId(req);
        const updated = await transitionStatus({
            req,
            dbEntity: dbEntities.TimesheetHeaders,
            entityName: 'TimesheetHeaders',
            id,
            allowedFrom: ['SUBMITTED'],
            toStatus: 'APPROVED',
            allowedRoles: ['Admin'],
            reason: req.data?.reason || 'Approved for billing'
        });
        if (updated && updated.status_code === 'APPROVED') {
            await UPDATE(Timesheets).set({ status_code: 'APPROVED' }).where({ header_ID: id });
        }
        return updated;
    });

    srv.on('rejectTimesheet', TimesheetHeaders, async (req) => {
        if (!req.user || !req.user.is('Admin')) {
            return req.reject(403, 'Only Administrators can reject timesheets.');
        }
        const reason = String(req.data?.reason || '').trim();
        if (!reason) {
            return req.error(400, 'A reason is required when rejecting a timesheet.');
        }
        const id = getBoundHeaderId(req);
        const updated = await transitionStatus({
            req,
            dbEntity: dbEntities.TimesheetHeaders,
            entityName: 'TimesheetHeaders',
            id,
            allowedFrom: ['SUBMITTED'],
            toStatus: 'REJECTED',
            allowedRoles: ['Admin'],
            reason
        });
        if (updated && updated.status_code === 'REJECTED') {
            await UPDATE(Timesheets).set({ status_code: 'REJECTED' }).where({ header_ID: id });
        }
        return updated;
    });

    // ─── Propagate header status to items ────────────────────────────────────
    srv.after(['CREATE', 'UPDATE', 'SAVE'], TimesheetHeaders, async (data, req) => {
        if (!req.target.isDraft && data && data.status_code) {
            const headerId = data.ID || (req.data && req.data.ID) ||
                (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            if (headerId) {
                await UPDATE(Timesheets)
                    .set({ status_code: data.status_code })
                    .where({ header_ID: headerId });
            }
        }
    });
}

module.exports = { registerTimesheetsHandlers };
