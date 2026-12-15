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
const { startCleanupJobs } = require('./cleanup');

function start(portOverride) {
    assertRequiredEnv();

    const app = express();
    const httpServer = require('node:http').createServer(app);
    const io = initSocket(httpServer, CLIENT_ORIGIN);

    app.use(helmet());
    app.use(express.json());
    app.use(express.static(path.join(__dirname, '..', 'public')));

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

    mongoose
        .connect(MONGODB_URI)
        .then(() => logger.info('✅ MongoDB connected'))
        .catch(err => logger.error('❌ MongoDB connection error:', err));

    if (process.env.NODE_ENV !== 'test') {
        loadHintsFromAPI().catch(err => logger.error('❌ Hint preload failed:', err));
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
