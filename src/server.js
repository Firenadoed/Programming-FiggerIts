// Entry point: wires config, middleware, routes, sockets, and DB together.
// Game logic lives in gameLogic.js / hints.js, schemas in models.js,
// HTTP routes in routes.js, and realtime handling in socket.js.
const dns = require('node:dns');
dns.setServers(['1.1.1.1', '8.8.8.8']);

const express = require('express');
const helmet = require('helmet');
const path = require('node:path');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');

const logger = require('./logger');
const { PORT, MONGODB_URI, CLIENT_ORIGIN, assertRequiredEnv } = require('./config');
const { registerRoutes } = require('./routes');
const { initSocket } = require('./socket');
const { loadHintsFromAPI } = require('./hints');
const { loadPhrases } = require('./phraseSource');
const { startCleanupJobs } = require('./cleanup');

function start(portOverride) {
    assertRequiredEnv();

    const app = express();
    // Only trust X-Forwarded-For when explicitly deployed behind a proxy
    // (e.g. TRUST_PROXY=1 on Render/Railway), so rate-limit IPs are correct
    // there without allowing header spoofing when directly exposed.
    if (process.env.TRUST_PROXY) {
        app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? true : process.env.TRUST_PROXY);
    }
    const httpServer = require('node:http').createServer(app);
    const io = initSocket(httpServer, CLIENT_ORIGIN);

    // CSP: no inline event handlers (script-src-attr 'none') — buttons bind
    // via data-action in index.js. Inline style attributes in the static
    // HTML (display:none toggles) keep style-src-attr 'unsafe-inline'.
    // connect-src allows the same-origin Socket.IO websocket.
    app.use(
        helmet({
            contentSecurityPolicy: {
                directives: {
                    defaultSrc: ["'self'"],
                    scriptSrc: ["'self'"],
                    scriptSrcAttr: ["'none'"],
                    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                    styleSrcAttr: ["'unsafe-inline'"],
                    imgSrc: ["'self'", 'data:'],
                    connectSrc: ["'self'", 'ws:', 'wss:'],
                    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
                    objectSrc: ["'none'"],
                    baseUri: ["'self'"],
                    formAction: ["'self'"],
                    frameAncestors: ["'self'"],
                },
            },
        })
    );
    app.use(express.json());
    // Cache media assets (images/sounds/fonts) for a day. HTML/JS/CSS are
    // unhashed filenames, so they must revalidate every load — otherwise
    // browsers keep running yesterday's JS against today's HTML for a day.
    app.use(
        express.static(path.join(__dirname, '..', 'public'), {
            maxAge: '1d',
            setHeaders(res, filePath) {
                if (/\.(html|js|css)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
            },
        })
    );

    // Rate limiting
    app.use(
        '/api/',
        rateLimit({ windowMs: 15 * 60 * 1000, max: 100 })
    );
    // Stricter limit on credential endpoints (brute-force protection)
    app.use(
        ['/login', '/register'],
        rateLimit({
            windowMs: 15 * 60 * 1000,
            max: 20,
            standardHeaders: true,
            legacyHeaders: false,
        })
    );

    registerRoutes(app);

    // JSON 404 for unknown API routes + generic error handling (no stack
    // traces or HTML error pages leak to clients, e.g. malformed JSON).
    app.use('/api', (req, res) => {
        res.status(404).json({ error: 'Not found' });
    });
    app.use((err, req, res, _next) => {
        if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
            return res.status(400).json({ error: 'Invalid JSON' });
        }
        logger.error('Unhandled error:', err);
        return res.status(500).json({ error: 'Server error' });
    });

    mongoose
        .connect(MONGODB_URI)
        .then(() => logger.info('✅ MongoDB connected'))
        .catch(err => logger.error('❌ MongoDB connection error:', err));

    if (process.env.NODE_ENV !== 'test') {
        loadHintsFromAPI().catch(err => logger.error('❌ Hint preload failed:', err));
        loadPhrases().catch(err => logger.error('❌ Phrase preload failed:', err));
    }
    const stopCleanupJobs = startCleanupJobs();

    const port = portOverride ?? PORT;
    httpServer.listen(port, () => {
        logger.info(`🚀 Server running on http://localhost:${port}`);
    });

    async function close() {
        stopCleanupJobs();
        httpServer.closeAllConnections?.();
        await new Promise(resolve => {
            const timer = setTimeout(resolve, 2000);
            try {
                io.close(() => {
                    clearTimeout(timer);
                    resolve();
                });
            } catch {
                clearTimeout(timer);
                resolve();
            }
        });
        if (httpServer.listening) {
            await new Promise(resolve => httpServer.close(() => resolve()));
        }
    }

    return { app, httpServer, io, close };
}

if (require.main === module) {
    start();
}

module.exports = { start };
