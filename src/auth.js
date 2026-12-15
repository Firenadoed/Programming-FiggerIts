const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('./config');

function tokenFromCookieHeader(cookieHeader) {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(';')) {
        const [name, ...rest] = part.trim().split('=');
        if (name === 'authToken') return decodeURIComponent(rest.join('='));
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

    if (!token) {
        return res.status(401).json({ error: 'No token provided' });
    }

    try {
        const decoded = jwt.verify(token, JWT_SECRET);

        // Strict check - prevents garbage tokens from passing
        if (!decoded.username || !decoded.userId) {
            return res.status(401).json({ error: 'Invalid token payload' });
        }

        req.user = decoded;
        next();
    } catch {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

module.exports = { verifyToken, tokenFromCookieHeader };
