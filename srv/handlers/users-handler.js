const cds = require('@sap/cds');
const { hashPassword, validatePasswordPolicy } = require('./auth-helper');
const {
    MAX_PROFILE_PIC_BYTES,
    matchesMagicBytes,
    readContentToBuffer,
    validateFileMetadata
} = require('./upload-helper');

async function getCurrentUser(srv, currentUsername) {
    const { Users } = srv.entities;
    if (!currentUsername) return null;
    return await SELECT.one.from(Users).where({ username: currentUsername });
}

function registerUsersHandlers(srv) {
    const { Users } = srv.entities;
    const dbUsers = cds.entities('contractmanagement').Users;

    // ─── Prevent privilege escalation & enforce field whitelist on self-update ──
    const SYSTEM_KEYS = new Set(['ID']);
    const ALLOWED_USER_FIELDS = new Set(['firstName', 'lastName', 'phoneCountryCode', 'phone', 'email', 'companyName', 'profilePic', 'profilePicMimeType', 'profilePicFileName']);

    srv.before(['UPDATE', 'PATCH'], Users, async (req) => {
        if (req.user.is('Admin')) return;

        const currentUser = await getCurrentUser(srv, req.user.id);
        if (!currentUser) {
            return req.reject(403, 'Forbidden: User not found.');
        }

        const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
        if (targetId && targetId !== currentUser.ID) {
            return req.reject(403, 'Forbidden: You can only update your own user record.');
        }
        for (const key of Object.keys(req.data || {})) {
            if (!SYSTEM_KEYS.has(key) && !ALLOWED_USER_FIELDS.has(key)) {
                return req.reject(403, `Forbidden: You cannot modify field '${key}'.`);
            }
        }
    });

    // ─── Admin: Reset Password action ────────────────────────────────────────
    srv.on('resetPassword', async (req) => {
        if (!req.user.is('Admin')) {
            return req.reject(403, 'Forbidden: Only administrators can reset user passwords.');
        }

        const { userId, newPassword } = req.data;
        if (!userId || !newPassword) {
            return req.error(400, 'User ID and new password are required.');
        }

        const pwCheck = validatePasswordPolicy(newPassword);
        if (!pwCheck.valid) {
            return req.error(400, pwCheck.reason);
        }

        const targetUser = await SELECT.one.from(Users).where({ ID: userId });
        if (!targetUser) {
            return req.error(404, `User with ID ${userId} not found.`);
        }

        await UPDATE(dbUsers).set({
            password: hashPassword(newPassword),
            passwordChangedAt: new Date().toISOString()
        }).where({ ID: userId });
        return `Password for user '${targetUser.username}' has been successfully reset.`;
    });

    // ─── Intercept standard OData PUT stream uploads to validate & extract Slug/Content-Type ───
    srv.before(['UPDATE', 'PUT'], Users, async (req) => {
        if (req.data.profilePic !== undefined && req.data.profilePic !== null) {
            const headers = req.http?.req?.headers || {};
            if (headers['slug'] || headers['Slug']) {
                try {
                    req.data.profilePicFileName = decodeURIComponent(headers['slug'] || headers['Slug']);
                } catch {
                    req.data.profilePicFileName = String(headers['slug'] || headers['Slug']);
                }
            }
            const contentType = headers['content-type'] || headers['Content-Type'];
            if (contentType) {
                req.data.profilePicMimeType = String(contentType).split(';')[0].trim().toLowerCase();
            }
            const contentLength = Number(headers['content-length']);
            if (Number.isFinite(contentLength) && contentLength > MAX_PROFILE_PIC_BYTES) {
                return req.error(413, `Profile picture exceeds maximum allowed size of ${MAX_PROFILE_PIC_BYTES / (1024 * 1024)} MB.`);
            }
            const metaCheck = validateFileMetadata({
                mimeType: req.data.profilePicMimeType,
                fileName: req.data.profilePicFileName || 'profile.png',
                imagesOnly: true
            });
            if (!metaCheck.ok) {
                return req.error(metaCheck.status, metaCheck.message);
            }
            let buf;
            try {
                buf = await readContentToBuffer(req.data.profilePic, MAX_PROFILE_PIC_BYTES);
            } catch (err) {
                return req.error(err.status || 413, err.message);
            }
            if (!buf || !matchesMagicBytes(buf, metaCheck.normMime)) {
                return req.error(400, `Profile picture content does not match declared type '${metaCheck.normMime}'.`);
            }
            req.data.profilePic = buf;
            req.data.profilePicMimeType = metaCheck.normMime;
            req.data.profilePicFileName = metaCheck.cleanName;
        }
    });

    // ─── Custom Action: updateProfilePic ──────────────────────────────────────────
    srv.on('updateProfilePic', async (req) => {
        const { userId, fileName, mimeType, content } = req.data;
        if (!userId || !content) {
            return req.error(400, 'User ID and profile picture content are required.');
        }

        const user = await SELECT.one.from(Users).where({ ID: userId });
        if (!user) {
            return req.error(404, `User with ID ${userId} not found.`);
        }

        if (!req.user.is('Admin') && req.user.id !== user.username) {
            return req.reject(403, 'Forbidden: You can only update your own profile picture.');
        }

        const metaCheck = validateFileMetadata({
            mimeType: mimeType || 'image/png',
            fileName: fileName || 'profile.png',
            imagesOnly: true
        });
        if (!metaCheck.ok) {
            return req.error(metaCheck.status, metaCheck.message);
        }

        let buffer;
        try {
            const base64Data = String(content).replace(/^data:image\/\w+;base64,/, '');
            buffer = Buffer.from(base64Data, 'base64');
        } catch {
            return req.error(400, 'Invalid base64 payload.');
        }

        if (buffer.length > MAX_PROFILE_PIC_BYTES) {
            return req.error(413, `Profile picture exceeds maximum allowed size of ${MAX_PROFILE_PIC_BYTES / (1024 * 1024)} MB.`);
        }
        if (!matchesMagicBytes(buffer, metaCheck.normMime)) {
            return req.error(400, `Profile picture content does not match declared type '${metaCheck.normMime}'.`);
        }

        await UPDATE(Users)
            .set({
                profilePic: buffer,
                profilePicMimeType: metaCheck.normMime,
                profilePicFileName: metaCheck.cleanName
            })
            .where({ ID: userId });

        return 'Profile picture updated successfully.';
    });

    srv.on('removeProfilePic', async (req) => {
        const { userId } = req.data;
        if (!userId) return req.error(400, 'User ID is required.');

        const user = await SELECT.one.from(Users).where({ ID: userId });
        if (!user) return req.error(404, `User with ID ${userId} not found.`);

        if (!req.user.is('Admin') && req.user.id !== user.username) {
            return req.reject(403, 'Forbidden: You can only remove your own profile picture.');
        }

        await UPDATE(Users)
            .set({ profilePic: null, profilePicMimeType: null, profilePicFileName: null })
            .where({ ID: userId });

        return 'Profile picture removed successfully.';
    });
}

module.exports = { getCurrentUser, registerUsersHandlers };
