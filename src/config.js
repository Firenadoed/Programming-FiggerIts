require('dotenv').config();

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;
const MONGODB_URI = process.env.MONGODB_URI;
const CLIENT_ORIGIN =
    process.env.CLIENT_ORIGIN || [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];

// External content APIs (keyless). Defaults are the public endpoints;
// override via env to mirror/proxy them or point at a local stub.
const DATAMUSE_BASE_URL = (process.env.DATAMUSE_BASE_URL || 'https://api.datamuse.com').replace(/\/$/, '');
const WIKIPEDIA_API_URL = process.env.WIKIPEDIA_API_URL || 'https://en.wikipedia.org/w/api.php';

function assertRequiredEnv() {
    if (!JWT_SECRET || !MONGODB_URI) {
        console.error(
            '❌ Missing required environment variables: JWT_SECRET and/or MONGODB_URI. ' +
                'Copy .env.example to .env and fill them in.'
        );
        process.exit(1);
    }
}

module.exports = { PORT, JWT_SECRET, MONGODB_URI, CLIENT_ORIGIN, DATAMUSE_BASE_URL, WIKIPEDIA_API_URL, assertRequiredEnv };
