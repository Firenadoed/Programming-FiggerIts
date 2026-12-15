require('dotenv').config();

const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET;
const MONGODB_URI = process.env.MONGODB_URI;
const CLIENT_ORIGIN =
    process.env.CLIENT_ORIGIN || [`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`];

function assertRequiredEnv() {
    if (!JWT_SECRET || !MONGODB_URI) {
        console.error(
            '❌ Missing required environment variables: JWT_SECRET and/or MONGODB_URI. ' +
                'Copy .env.example to .env and fill them in.'
        );
        process.exit(1);
    }
}

module.exports = { PORT, JWT_SECRET, MONGODB_URI, CLIENT_ORIGIN, assertRequiredEnv };
