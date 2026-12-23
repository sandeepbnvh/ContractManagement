const cds = require('@sap/cds');
const { hashPassword, validatePasswordPolicy } = require('./auth-helper');

async function getCurrentUser(srv, currentUsername) {
    const { Users } = srv.entities;
    if (!currentUsername) return null;
    return await SELECT.one.from(Users).where({ username: currentUsername });
}

function registerUsersHandlers(srv) {
    const { Users } = srv.entities;
    const dbUsers = cds.entities('contractmanagement').Users;

    const targets = [Users];
    if (Users.drafts) targets.push(Users.drafts);

    // ─── Prevent privilege escalation & enforce field whitelist on self-update ──
    const SYSTEM_KEYS = new Set(['ID', 'IsActiveEntity', 'HasActiveEntity', 'HasDraftEntity', 'DraftAdministrativeData_DraftUUID']);
    const ALLOWED_USER_FIELDS = new Set(['firstName', 'lastName', 'phone', 'email', 'companyName', 'profilePic', 'profilePicMimeType', 'profilePicFileName']);

    srv.before(['UPDATE', 'PATCH'], targets, async (req) => {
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

        await UPDATE(dbUsers).set({ password: hashPassword(newPassword) }).where({ ID: userId });
        return `Password for user '${targetUser.username}' has been successfully reset.`;
    });

    // ─── Intercept standard OData PUT stream uploads to extract Slug/Content-Type ───
    srv.before(['UPDATE', 'PUT'], targets, async (req) => {
        if (req.data.profilePic && req.http && req.http.req) {
            const slug = req.http.req.headers['slug'] || req.http.req.headers['Slug'];
            if (slug) {
                req.data.profilePicFileName = decodeURIComponent(slug);
            }
            const contentType = req.http.req.headers['content-type'] || req.http.req.headers['Content-Type'];
            if (contentType) {
                req.data.profilePicMimeType = contentType;
            }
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

        let buffer;
        try {
            const base64Data = content.replace(/^data:image\/\w+;base64,/, '');
            buffer = Buffer.from(base64Data, 'base64');
        } catch {
            return req.error(400, 'Invalid base64 payload.');
        }

        await UPDATE(Users)
            .set({
                profilePic: buffer,
                profilePicMimeType: mimeType || 'image/png',
                profilePicFileName: fileName || 'profile.png'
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
