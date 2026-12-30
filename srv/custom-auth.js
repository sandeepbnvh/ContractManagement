const cds = require('@sap/cds');
const passport = require('passport');
const { Strategy: JwtStrategy, ExtractJwt } = require('passport-jwt');
const { getJwtSecret, isJwtIdRevoked } = require('./handlers/auth-helper');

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
    if (req?.cookies?.jwt_token) {
        return req.cookies.jwt_token;
    }
    if (req?.headers?.cookie) {
        for (const part of req.headers.cookie.split(';')) {
            const idx = part.indexOf('=');
            if (idx > -1 && part.slice(0, idx).trim() === 'jwt_token') {
                return decodeURIComponent(part.slice(idx + 1).trim());
            }
        }
    }
    return null;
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
        if (jwtPayload.jti && isJwtIdRevoked(jwtPayload.jti)) {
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
        if (user.passwordChangedAt) {
            const changedMs = new Date(user.passwordChangedAt).getTime();
            if (Number.isFinite(changedMs)) {
                if (Number.isFinite(jwtPayload.iatMs) && jwtPayload.iatMs < changedMs) {
                    return done(null, false);
                }
                const changedSec = Math.floor(changedMs / 1000);
                if (jwtPayload.iat && jwtPayload.iat < changedSec) {
                    return done(null, false);
                }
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
                req.user = appUser;
                if (cds.context) cds.context.user = appUser;
            } else {
                // Delegate enforcement of @requires / @restrict to CAP's authorization layer
                req.user = cds.User.anonymous;
                if (cds.context) cds.context.user = cds.User.anonymous;
            }

            next();
        })(req, res, next);
    });
};
