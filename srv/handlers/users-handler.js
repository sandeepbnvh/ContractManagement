const cds = require('@sap/cds');

// Helper to get or auto-register mock users in development
async function getCurrentUser(srv, currentUsername) {
    const { Users } = srv.entities;
    if (!currentUsername) return null;
    let user = await SELECT.one.from(Users).where({ username: currentUsername });
    if (!user && process.env.NODE_ENV !== 'production' && (currentUsername === 'alice' || currentUsername === 'mock' || currentUsername === 'authenticated')) {
        const userId = cds.utils.uuid();
        let consultantId = null;
        if (currentUsername !== 'alice') {
            consultantId = '11111111-1111-1111-1111-111111111111';
        }
        await INSERT.into(Users).entries({
            ID: userId,
            username: currentUsername,
            password: 'password',
            email: `${currentUsername}@example.com`,
            userType_code: currentUsername === 'alice' ? 'ADMIN' : 'CONSULTANT',
            consultant_ID: consultantId
        });
        user = await SELECT.one.from(Users).where({ username: currentUsername });
    }
    return user;
}

function registerUsersHandlers(srv) {
    const { Users } = srv.entities;

    // Admin-only User Management
    srv.before(['CREATE', 'READ', 'UPDATE', 'DELETE'], 'Users', async (req) => {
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

        await UPDATE(Users)
            .set({ password: newPassword })
            .where({ ID: userId });

        return `Password for user '${targetUser.username}' has been successfully reset.`;
    });
}

module.exports = {
    getCurrentUser,
    registerUsersHandlers
};
