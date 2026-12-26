const cds = require('@sap/cds');
const passport = require('passport');
const { Strategy: JwtStrategy, ExtractJwt } = require('passport-jwt');
const { getJwtSecret } = require('./handlers/auth-helper');

class AppUser extends cds.User {
    constructor({ id, roles, attr }) {
        super({ id, roles, attr });
    }
}

const ROLE_MAP = {
    ADMIN: 'Admin',
    CONSULTANT: 'Consultant',
    PARTNER: 'Partner'
};

function extractJwtFromCookie(req) {
    let token = req?.cookies?.jwt_token || null;
    if (!token && req?.headers?.cookie) {
        try {
            for (const part of req.headers.cookie.split(';')) {
                const idx = part.indexOf('=');
                if (idx > -1 && part.slice(0, idx).trim() === 'jwt_token') {
                    token = part.slice(idx + 1).trim();
                    break;
                }
            }
        } catch {
            // Ignore malformed cookie header
        }
    }
    return token;
}

const opts = {
    jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        extractJwtFromCookie
    ]),
    secretOrKey: getJwtSecret(),
    algorithms: ['HS256'],
    ignoreExpiration: false
};

passport.use(new JwtStrategy(opts, async (jwtPayload, done) => {
    try {
        const username = jwtPayload?.username;
        if (!username) {
            return done(null, false);
        }

        const Users = cds.entities('contractmanagement')?.Users;
        if (!Users) {
            return done(null, false);
        }

        const user = await SELECT.one.from(Users).where({ username });
        if (!user || user.isDisabled === true) {
            return done(null, false);
        }

        // Revoke JWTs issued before the latest password change/reset
        if (user.passwordChangedAt && jwtPayload.iat) {
            const changedSec = Math.floor(new Date(user.passwordChangedAt).getTime() / 1000);
            if (Number.isFinite(changedSec) && jwtPayload.iat < changedSec) {
                return done(null, false);
            }
        }

        return done(null, user);
    } catch (err) {
        return done(err, false);
    }
}));

const passportInit = passport.initialize();

module.exports = (req, res, next) => {
    passportInit(req, res, () => {
        passport.authenticate('jwt', { session: false }, (err, user) => {
            if (err) {
                return next(err);
            }

            if (user) {
                const mappedRole = ROLE_MAP[user.userType_code] || user.userType_code;
                const appUser = new AppUser({
                    id: user.username,
                    roles: [mappedRole, 'authenticated-user'],
                    attr: {
                        consultantId: user.consultant_ID || null,
                        businessPartnerId: user.businessPartner_ID || null
                    }
                });
                req.user = cds.context.user = appUser;
            } else {
                // Delegate enforcement of @requires / @restrict to CAP's authorization layer
                req.user = cds.context.user = cds.User.anonymous;
            }

            next();
        })(req, res, next);
    });
};
