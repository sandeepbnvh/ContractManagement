const cds = require('@sap/cds');
const {
    MAX_ATTACHMENT_BYTES,
    matchesMagicBytes,
    readContentToBuffer,
    validateFileMetadata
} = require('./upload-helper');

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

async function validateAttachmentUpload(req, Attachments) {
    const d = req.data || {};
    const headers = req.http?.req?.headers || {};

    if (headers['slug'] || headers['Slug']) {
        try {
            d.fileName = decodeURIComponent(headers['slug'] || headers['Slug']);
        } catch {
            d.fileName = String(headers['slug'] || headers['Slug']);
        }
    }
    if (d.content !== undefined && (headers['content-type'] || headers['Content-Type'])) {
        const hdrMime = String(headers['content-type'] || headers['Content-Type']).split(';')[0].trim().toLowerCase();
        if (hdrMime && hdrMime !== 'application/json') {
            d.mimeType = hdrMime;
        }
    }

    const contentLength = Number(headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_ATTACHMENT_BYTES) {
        return req.error(413, `Attachment exceeds maximum allowed size of ${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB.`);
    }

    let fileName = d.fileName;
    let mimeType = d.mimeType;

    // On PUT .../content, fall back to stored metadata only if headers didn't override it
    if (req.event === 'UPDATE' && d.content !== undefined && (!fileName || !mimeType)) {
        const targetId = d.ID || req.params?.[0]?.ID || req.params?.[0];
        if (targetId && Attachments) {
            const existing = await SELECT.one.from(Attachments).columns('fileName', 'mimeType').where({ ID: targetId });
            if (existing) {
                fileName = fileName || existing.fileName;
                mimeType = mimeType || existing.mimeType;
            }
        }
    }

    const hasContent = d.content !== undefined && d.content !== null;
    if (hasContent || fileName || mimeType) {
        const metaCheck = validateFileMetadata({ mimeType, fileName, imagesOnly: false });
        if (!metaCheck.ok) {
            return req.error(metaCheck.status, metaCheck.message);
        }
        d.fileName = metaCheck.cleanName;
        d.mimeType = metaCheck.normMime;

        if (hasContent) {
            let buf;
            try {
                buf = await readContentToBuffer(d.content, MAX_ATTACHMENT_BYTES);
            } catch (err) {
                return req.error(err.status || 413, err.message);
            }
            if (!buf || !matchesMagicBytes(buf, metaCheck.normMime)) {
                return req.error(400, `File content does not match declared type '${metaCheck.normMime}'.`);
            }
            d.content = buf;
            d.size = buf.length;
        }
    }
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
        if (req.event === 'UPDATE' && req.data?.refId && (!allowed || !allowed.has(req.data.refId))) {
            return req.reject(403, 'Forbidden: You do not have access to the target record.');
        }
    };

    srv.before('READ', 'Notes', scopeRead);
    srv.before('READ', 'Attachments', scopeRead);
    srv.before('CREATE', 'Notes', enforceCreate('author'));
    srv.before('CREATE', 'Attachments', async (req) => {
        await validateAttachmentUpload(req, Attachments);
        if (req.errors?.length) return;
        return enforceCreate('uploadedBy')(req);
    });
    srv.before(['UPDATE', 'DELETE'], 'Notes', enforceMutation(Notes, 'author'));
    srv.before(['UPDATE', 'DELETE'], 'Attachments', async (req) => {
        if (req.event === 'UPDATE') {
            await validateAttachmentUpload(req, Attachments);
            if (req.errors?.length) return;
        }
        return enforceMutation(Attachments, 'uploadedBy')(req);
    });
}

module.exports = {
    registerAttachmentsHandlers
};
