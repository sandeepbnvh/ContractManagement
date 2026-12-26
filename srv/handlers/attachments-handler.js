const cds = require('@sap/cds');

async function getAllowedRefIds(user) {
    if (!user || user.is('Admin')) return null; // null = unrestricted (Admin)

    const {
        ProjectAssignments,
        TimesheetHeaders,
        Timesheets,
        CustomerContracts,
        VendorContracts,
        CustomerPOs,
        VendorPOs,
        CustomerInvoices,
        VendorInvoices,
        Projects
    } = cds.entities('contractmanagement');

    const ids = new Set();
    const consultantId = user.attr?.consultantId;
    const bpId = user.attr?.businessPartnerId;

    if (user.is('Consultant') && consultantId) {
        ids.add(consultantId);
        const [assigns, headers, entries] = await Promise.all([
            SELECT.from(ProjectAssignments).columns('project_ID').where({ consultant_ID: consultantId }),
            SELECT.from(TimesheetHeaders).columns('ID').where({ consultant_ID: consultantId }),
            SELECT.from(Timesheets).columns('ID').where({ consultant_ID: consultantId })
        ]);
        for (const a of assigns) if (a.project_ID) ids.add(a.project_ID);
        for (const h of headers) if (h.ID) ids.add(h.ID);
        for (const e of entries) if (e.ID) ids.add(e.ID);
    }

    if (user.is('Partner') && bpId) {
        ids.add(bpId);
        const [cc, vc, ci, vi, projs] = await Promise.all([
            SELECT.from(CustomerContracts).columns('ID').where({ customer_ID: bpId }),
            SELECT.from(VendorContracts).columns('ID').where({ vendor_ID: bpId }),
            SELECT.from(CustomerInvoices).columns('ID').where({ customer_ID: bpId }),
            SELECT.from(VendorInvoices).columns('ID').where({ vendor_ID: bpId }),
            SELECT.from(Projects).columns('ID').where({ customer_ID: bpId })
        ]);
        const ccIds = cc.map(r => r.ID).filter(Boolean);
        const vcIds = vc.map(r => r.ID).filter(Boolean);
        for (const id of [...ccIds, ...vcIds]) ids.add(id);
        for (const r of [...ci, ...vi, ...projs]) if (r.ID) ids.add(r.ID);

        if (ccIds.length) {
            const cpos = await SELECT.from(CustomerPOs).columns('ID').where({ customerContract_ID: { in: ccIds } });
            for (const r of cpos) if (r.ID) ids.add(r.ID);
        }
        if (vcIds.length) {
            const vpos = await SELECT.from(VendorPOs).columns('ID').where({ vendorContract_ID: { in: vcIds } });
            for (const r of vpos) if (r.ID) ids.add(r.ID);
        }
    }

    return ids;
}

const ALLOWED_MIME_TYPES = new Set([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
const ALLOWED_EXTENSIONS = new Set([
    '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif',
    '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx'
]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

function validateAttachmentUpload(req) {
    const { mimeType, fileName, content } = req.data || {};
    if (!fileName || !mimeType) return;

    const cleanName = String(fileName).replace(/[/\\]/g, '_').trim();
    const dotIdx = cleanName.lastIndexOf('.');
    const ext = dotIdx >= 0 ? cleanName.slice(dotIdx).toLowerCase() : '';
    const normMime = String(mimeType).split(';')[0].trim().toLowerCase();

    if (!ALLOWED_MIME_TYPES.has(normMime)) {
        return req.error(400, `Unsupported attachment MIME type '${normMime}'. Allowed: PDF, PNG, JPEG, WebP, GIF, TXT, CSV, DOC/DOCX, XLS/XLSX.`);
    }
    if (!ALLOWED_EXTENSIONS.has(ext)) {
        return req.error(400, `Unsupported attachment file extension '${ext || '(none)'}'.`);
    }
    if (content && Buffer.isBuffer(content) && content.length > MAX_UPLOAD_BYTES) {
        return req.error(413, `Attachment exceeds maximum allowed size of ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`);
    }
    req.data.fileName = cleanName;
}

function registerAttachmentsHandlers(srv) {
    const { Notes, Attachments } = srv.entities;

    const scopeRead = async (req) => {
        const allowed = await getAllowedRefIds(req.user);
        if (allowed === null) return; // Admin
        if (allowed.size === 0) {
            req.query.where({ refId: '__NO_ACCESS__' });
            return;
        }
        req.query.where({ refId: { in: [...allowed] } });
    };

    const enforceCreate = (ownerField) => async (req) => {
        req.data[ownerField] = req.user ? req.user.id : 'anonymous';
        const allowed = await getAllowedRefIds(req.user);
        if (allowed === null) return;
        if (!req.data.refId || !allowed.has(req.data.refId)) {
            return req.reject(403, 'Forbidden: You do not have access to this record.');
        }
    };

    const enforceMutation = (entity, ownerField) => async (req) => {
        if (req.user && req.user.is('Admin')) return;
        const targetId = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
        if (!targetId) return req.reject(403, 'Forbidden.');

        const existing = await SELECT.one.from(entity).where({ ID: targetId });
        if (!existing) return req.reject(404, 'Not found.');

        const allowed = await getAllowedRefIds(req.user);
        const ownsRecord = existing[ownerField] === req.user?.id;
        const hasRefAccess = allowed && allowed.has(existing.refId);
        if (!ownsRecord || !hasRefAccess) {
            return req.reject(403, 'Forbidden: You can only modify or delete your own entries.');
        }
    };

    srv.before('READ', 'Notes', scopeRead);
    srv.before('READ', 'Attachments', scopeRead);
    srv.before('CREATE', 'Notes', enforceCreate('author'));
    srv.before('CREATE', 'Attachments', (req) => {
        validateAttachmentUpload(req);
        if (req.errors?.length) return;
        return enforceCreate('uploadedBy')(req);
    });
    srv.before(['UPDATE', 'DELETE'], 'Notes', enforceMutation(Notes, 'author'));
    srv.before(['UPDATE', 'DELETE'], 'Attachments', (req) => {
        if (req.event === 'UPDATE') {
            validateAttachmentUpload(req);
            if (req.errors?.length) return;
        }
        return enforceMutation(Attachments, 'uploadedBy')(req);
    });
}

module.exports = {
    registerAttachmentsHandlers
};
