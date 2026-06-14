const cds = require('@sap/cds');
const passport = require('passport');
const { Strategy: JwtStrategy, ExtractJwt } = require('passport-jwt');

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-contract-mgmt-key-2026';

const opts = {
    jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        (req) => {
            let token = null;
            if (req && req.cookies) {
                token = req.cookies['jwt_token'];
            }
            // Fallback if cookie-parser middleware is not registered
            if (!token && req && req.headers && req.headers.cookie) {
                try {
                    const cookies = req.headers.cookie.split(';').reduce((acc, c) => {
                        const parts = c.split('=');
                        acc[parts[0].trim()] = (parts[1] || '').trim();
                        return acc;
                    }, {});
                    token = cookies['jwt_token'];
                } catch (e) {
                    // Ignore cookie parsing errors
                }
            }
            return token;
        }
    ]),
    secretOrKey: JWT_SECRET
};

passport.use(new JwtStrategy(opts, async (jwtPayload, done) => {
    try {
        const username = jwtPayload.username;
        if (!username) {
            return done(null, false, { message: 'No username in token' });
        }

        const Users = cds.entities('contractmanagement').Users;
        if (!Users) {
            return done(null, false, { message: 'Users entity not loaded' });
        }

        const user = await SELECT.one.from(Users).where({ username });
        if (!user) {
            return done(null, false, { message: 'User not found' });
        }

        return done(null, user);
    } catch (err) {
        return done(err, false);
    }
}));

const passportInit = passport.initialize();

module.exports = (req, res, next) => {
    passportInit(req, res, () => {
        passport.authenticate('jwt', { session: false }, (err, user, info) => {
            if (err) {
                return next(err);
            }
            if (user) {
                let mappedRole = user.userType_code;
                if (user.userType_code === 'ADMIN') mappedRole = 'Admin';
                else if (user.userType_code === 'CONSULTANT') mappedRole = 'Consultant';
                else if (user.userType_code === 'PARTNER') mappedRole = 'Partner';

                req.user = new cds.User({
                    id: user.username,
                    roles: [mappedRole, 'authenticated-user'],
                    attr: {
                        consultantId: user.consultant_ID || null,
                        businessPartnerId: user.businessPartner_ID || null
                    }
                });
            } else {
                // Public paths check to allow register, login, static HTML files, and OData metadata
                const path = req.originalUrl || req.path || req.url || '';
                const isPublicPath = path.includes('/$metadata') || 
                                     path.includes('/$batch') || 
                                     path.includes('/login') || 
                                     path.includes('/register') || 
                                     path.includes('/googleAuth') || 
                                     path === '/' || 
                                     !path.startsWith('/odata/v4/');
                
                if (!isPublicPath) {
                    return res.status(401).send('Unauthorized: Invalid or missing session token.');
                }
            }
            next();
        })(req, res, next);
    });
};
