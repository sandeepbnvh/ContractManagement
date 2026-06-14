const cds = require('@sap/cds');

/**
 * Auto-registers mock users (alice = Admin) in dev/test mode.
 * In production this should be disabled.
 */
async function getCurrentUser(srv, currentUsername) {
    const { Users } = srv.entities;
    if (!currentUsername) return null;
    let user = await SELECT.one.from(Users).where({ username: currentUsername });
    if (!user && process.env.NODE_ENV !== 'production' &&
        (currentUsername === 'alice' || currentUsername === 'mock' || currentUsername === 'authenticated')) {
        const userId = cds.utils.uuid();
        await INSERT.into(Users).entries({
            ID: userId,
            username: currentUsername,
            password: 'password',
            email: `${currentUsername}@example.com`,
            userType_code: currentUsername === 'alice' ? 'ADMIN' : 'CONSULTANT',
            consultant_ID: currentUsername !== 'alice' ? '11111111-1111-1111-1111-111111111111' : null
        });
        user = await SELECT.one.from(Users).where({ username: currentUsername });
    }
    return user;
}

function registerUsersHandlers(srv) {
    const { Users } = srv.entities;

    const targets = [Users];
    if (Users.drafts) targets.push(Users.drafts);

    // ─── CRUD access control for Users ───────────────────────────────────────
    srv.before(['CREATE', 'READ', 'UPDATE', 'DELETE'], targets, async (req) => {
        const currentUsername = req.user && req.user.id;
        if (!currentUsername) {
            return req.error(401, 'Unauthorized: Authentication required.');
        }

        const currentUser = await getCurrentUser(srv, currentUsername);
        if (!currentUser) {
            return req.error(403, 'Forbidden: User not found in database.');
        }

        const isAdmin = currentUser.userType_code === 'ADMIN';

        if (req.event === 'READ') {
            // Non-admin users can only read their own record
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

    // ─── Admin: Reset Password action ────────────────────────────────────────
    srv.on('resetPassword', async (req) => {
        const currentUsername = req.user && req.user.id;
        if (!currentUsername) {
            return req.error(401, 'Unauthorized: Authentication required.');
        }

        const currentUser = await getCurrentUser(srv, currentUsername);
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

        await UPDATE(Users).set({ password: newPassword }).where({ ID: userId });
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

        let buffer;
        try {
            const base64Data = content.replace(/^data:image\/\w+;base64,/, "");
            buffer = Buffer.from(base64Data, 'base64');
        } catch (e) {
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
}

module.exports = { getCurrentUser, registerUsersHandlers };
