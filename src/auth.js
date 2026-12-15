const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('./config');

function verifyToken(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).json({ error: 'No token provided' });
    }

    // Handle both "Bearer token" and raw token formats
    const token = authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : authHeader;

    try {
        const decoded = jwt.verify(token, JWT_SECRET);

        // Strict check - prevents garbage tokens from passing
        if (!decoded.username || !decoded.userId) {
            return res.status(401).json({ error: 'Invalid token payload' });
        }

        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Invalid or expired token' });
    }
}

module.exports = { verifyToken };
