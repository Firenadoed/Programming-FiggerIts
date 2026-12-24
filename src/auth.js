const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('./config');

function tokenFromCookieHeader(cookieHeader) {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(';')) {
        const [name, ...rest] = part.trim().split('=');
        if (name === 'authToken') {
            try {
                return decodeURIComponent(rest.join('='));
            } catch {
                return null; // malformed percent-encoding in a client-supplied cookie
            }
        }
    }
    return null;
}

function verifyToken(req, res, next) {
    const authHeader = req.headers.authorization;

    // Primary: httpOnly authToken cookie (set by /login). Fallback:
    // "Bearer token" / raw Authorization header for non-browser API clients.
    let token = tokenFromCookieHeader(req.headers.cookie);
    if (!token && authHeader) {
        token = authHeader.startsWith('Bearer ')
            ? authHeader.split(' ')[1]
            : authHeader;
    }

    // On any auth failure, clear both cookies so a stale marker cookie
    // can't cause a doomed /api/auth/validate call on every page load.
    const fail = message => {
        res.clearCookie('authToken', { path: '/' });
        res.clearCookie('authSession', { path: '/' });
        return res.status(401).json({ error: message });
    };

    if (!token) {
        return fail('No token provided');
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

        // Strict check - prevents garbage tokens from passing
        if (!decoded.username || !decoded.userId) {
            return fail('Invalid token payload');
        }

        req.user = decoded;
        next();
    } catch {
        return fail('Invalid or expired token');
    }
}

module.exports = { verifyToken, tokenFromCookieHeader };
