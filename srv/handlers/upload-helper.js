'use strict';

const ALLOWED_IMAGE_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif'
]);
const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

const ALLOWED_ATTACHMENT_MIMES = new Set([
    ...ALLOWED_IMAGE_MIMES,
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
    ...ALLOWED_IMAGE_EXTENSIONS,
    '.pdf', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx'
]);

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_PROFILE_PIC_BYTES = 5 * 1024 * 1024; // 5 MB

function normalizeMime(mimeType) {
    return String(mimeType || '').split(';')[0].trim().toLowerCase();
}

function sanitizeFileName(fileName) {
    return String(fileName || '').replace(/[/\\\x00-\x1f]/g, '_').trim();
}

function getExtension(fileName) {
    const clean = sanitizeFileName(fileName);
    const idx = clean.lastIndexOf('.');
    return idx >= 0 ? clean.slice(idx).toLowerCase() : '';
}

function isSafeTextBuffer(buf) {
    if (!buf || buf.length === 0) return false;
    // Reject null bytes (binary) and HTML/SVG/script smuggling
    if (buf.includes(0x00)) return false;
    const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trimStart().toLowerCase();
    if (/^(<!doctype\s+html|<html\b|<script\b|<svg\b|<\?xml\b)/.test(head)) {
        return false;
    }
    return true;
}

function matchesMagicBytes(buf, normMime) {
    if (!Buffer.isBuffer(buf) || buf.length === 0) return false;
    switch (normMime) {
        case 'image/png':
            return buf.length >= 8 &&
                buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
                buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
        case 'image/jpeg':
            return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
        case 'image/gif': {
            if (buf.length < 6) return false;
            const sig = buf.subarray(0, 6).toString('ascii');
            return sig === 'GIF87a' || sig === 'GIF89a';
        }
        case 'image/webp':
            return buf.length >= 12 &&
                buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
                buf.subarray(8, 12).toString('ascii') === 'WEBP';
        case 'application/pdf':
            return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
        case 'application/msword':
        case 'application/vnd.ms-excel':
            return buf.length >= 8 &&
                buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0 &&
                buf[4] === 0xa1 && buf[5] === 0xb1 && buf[6] === 0x1a && buf[7] === 0xe1;
        case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
        case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
            return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b &&
                (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
        case 'text/plain':
        case 'text/csv':
            return isSafeTextBuffer(buf);
        default:
            return false;
    }
}

async function readContentToBuffer(content, maxBytes) {
    if (Buffer.isBuffer(content)) {
        if (content.length > maxBytes) {
            const err = new Error(`Upload exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
            err.status = 413;
            throw err;
        }
        return content;
    }
    if (typeof content === 'string') {
        const buf = Buffer.from(content, 'base64');
        if (buf.length > maxBytes) {
            const err = new Error(`Upload exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
            err.status = 413;
            throw err;
        }
        return buf;
    }
    if (content && typeof content.on === 'function') {
        return await new Promise((resolve, reject) => {
            const chunks = [];
            let total = 0;
            let settled = false;
            const fail = (err) => {
                if (settled) return;
                settled = true;
                if (typeof content.destroy === 'function') content.destroy();
                reject(err);
            };
            content.on('data', (chunk) => {
                const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                total += bufChunk.length;
                if (total > maxBytes) {
                    const err = new Error(`Upload exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
                    err.status = 413;
                    fail(err);
                    return;
                }
                chunks.push(bufChunk);
            });
            content.on('end', () => {
                if (settled) return;
                settled = true;
                resolve(Buffer.concat(chunks));
            });
            content.on('error', fail);
        });
    }
    return null;
}

function validateFileMetadata({ mimeType, fileName, imagesOnly = false }) {
    const allowedMimes = imagesOnly ? ALLOWED_IMAGE_MIMES : ALLOWED_ATTACHMENT_MIMES;
    const allowedExts = imagesOnly ? ALLOWED_IMAGE_EXTENSIONS : ALLOWED_ATTACHMENT_EXTENSIONS;

    const normMime = normalizeMime(mimeType);
    if (!normMime || !allowedMimes.has(normMime)) {
        return {
            ok: false,
            status: 400,
            message: imagesOnly
                ? `Unsupported image MIME type '${normMime || '(empty)'}'. Allowed: PNG, JPEG, WebP, GIF.`
                : `Unsupported attachment MIME type '${normMime || '(empty)'}'. Allowed: PDF, PNG, JPEG, WebP, GIF, TXT, CSV, DOC/DOCX, XLS/XLSX.`
        };
    }

    const cleanName = sanitizeFileName(fileName);
    const ext = getExtension(cleanName);
    if (!cleanName || !allowedExts.has(ext)) {
        return {
            ok: false,
            status: 400,
            message: `Unsupported file extension '${ext || '(none)'}'.`
        };
    }

    return { ok: true, normMime, cleanName };
}

module.exports = {
    ALLOWED_IMAGE_MIMES,
    ALLOWED_IMAGE_EXTENSIONS,
    ALLOWED_ATTACHMENT_MIMES,
    ALLOWED_ATTACHMENT_EXTENSIONS,
    MAX_ATTACHMENT_BYTES,
    MAX_PROFILE_PIC_BYTES,
    normalizeMime,
    sanitizeFileName,
    matchesMagicBytes,
    readContentToBuffer,
    validateFileMetadata
};
