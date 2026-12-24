// Socket.IO integration tests: real socket.io-client connections against
// the in-process server (fake Mongoose store, no database needed).
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.MONGODB_URI = 'mongodb://fake-for-tests';
process.env.PORT = '0';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { io: ioClient } = require('socket.io-client');
const { install } = require('./helpers/fakeMongoose.cjs');

install();
const { start } = require('../src/server');

let server;
let base;

before(async () => {
    server = start(0);
    await new Promise(resolve => server.httpServer.once('listening', resolve));
    base = `http://127.0.0.1:${server.httpServer.address().port}`;
});

after(async () => {
    await server.close();
});

function httpPost(path, body) {
    return new Promise((resolve, reject) => {
        const payload = JSON.stringify(body);
        const req = http.request(base + path, {
            method: 'POST',
            agent: false,
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }));
        });
        req.on('error', reject);
        req.write(payload);
        req.end();
    });
}

async function makeToken(username) {
    await httpPost('/register', { username, password: 'password123' });
    const res = await httpPost('/login', { username, password: 'password123' });
    assert.equal(res.status, 200);
    return res.body.token;
}

function connect(token) {
    return new Promise((resolve, reject) => {
        const client = ioClient(base, {
            auth: { token },
            transports: ['websocket'],
            reconnection: false,
        });
        client.once('connect', () => resolve(client));
        client.once('connect_error', reject);
        setTimeout(() => reject(new Error('connect timeout')), 5000).unref?.();
    });
}

function waitFor(socket, event, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), timeoutMs);
        socket.once(event, data => {
            clearTimeout(timer);
            resolve(data);
        });
    });
}

test('multiplayer: matchmaking pairs two clients and a solved phrase produces winner/loser', { timeout: 30000 }, async () => {
    const token1 = await makeToken('playerone');
    const token2 = await makeToken('playertwo');
    const c1 = await connect(token1);
    const c2 = await connect(token2);

    try {
        const found1 = waitFor(c1, 'match found');
        const found2 = waitFor(c2, 'match found');
        c1.emit('addmatch');
        c2.emit('addmatch');
        const [m1, m2] = await Promise.all([found1, found2]);
        assert.ok(m1.gameId && m1.gameId === m2.gameId);
        assert.equal(m1.opponentname, 'playertwo');
        assert.equal(m2.opponentname, 'playerone');
        assert.ok(Array.isArray(m1.positionNumbers) && m1.positionNumbers.length > 0);
        assert.equal('phrase' in m1, false);

        const winnerPromise = waitFor(c1, 'winner', 15000);
        const loserPromise = waitFor(c2, 'loser', 15000);

        // The server validates each guess against its specific tile, so
        // sweep letters per tile (frequency order) until each one hits.
        const tiles = [...new Set(m1.positionNumbers.filter(n => n > 0))];
        for (const tile of tiles) {
            for (const letter of 'ETAOINSHRDLUCMFWYPVBGKJQXZ') {
                const resultPromise = waitFor(c1, 'guess_result', 3000).catch(() => null);
                c1.emit('multiplayer_guess', { gameId: m1.gameId, letter, tileNumber: tile });
                const result = await resultPromise;
                assert.ok(result, `no guess_result for tile ${tile} letter ${letter}`);
                if (result.correct) break;
            }
        }

        const [win, lose] = await Promise.all([winnerPromise, loserPromise]);
        assert.ok(win.phrase && win.phrase.length > 0);
        assert.equal(lose.winner, 'playerone');
        assert.equal(lose.phrase, win.phrase);
    } finally {
        c1.disconnect();
        c2.disconnect();
    }
});

test('leaving mid-match notifies the opponent and ends the game', { timeout: 20000 }, async () => {
    const token1 = await makeToken('leaverone');
    const token2 = await makeToken('stayerone');
    const c1 = await connect(token1);
    const c2 = await connect(token2);

    try {
        const found1 = waitFor(c1, 'match found');
        const found2 = waitFor(c2, 'match found');
        c1.emit('addmatch');
        c2.emit('addmatch');
        const [m1] = await Promise.all([found1, found2]);

        const disconnected = waitFor(c2, 'opponent_disconnected', 3000);
        c1.emit('leave_game');
        const notice = await disconnected;
        assert.ok(notice);

        // The game is gone server-side: further guesses are rejected.
        const resultPromise = waitFor(c1, 'guess_result', 3000).catch(() => null);
        c1.emit('multiplayer_guess', { gameId: m1.gameId, letter: 'A', tileNumber: 1 });
        const result = await resultPromise;
        assert.ok(result && result.correct === false && /not found|finished/.test(result.error || result.message || ''),
            `expected rejected guess after leaving, got ${JSON.stringify(result)}`);
    } finally {
        c1.disconnect();
        c2.disconnect();
    }
});

test('chat is rate-limited per socket', { timeout: 20000 }, async () => {
    const token1 = await makeToken('chatterone');
    const token2 = await makeToken('chattertwo');
    const c1 = await connect(token1);
    const c2 = await connect(token2);

    try {
        let received = 0;
        c2.on('new message', () => { received++; });

        for (let i = 0; i < 10; i++) c1.emit('new message', { message: `spam ${i}` });
        await new Promise(r => setTimeout(r, 1500));
        assert.ok(received <= 5, `expected at most 5 broadcast messages, got ${received}`);
        assert.ok(received >= 1, 'expected at least one message through');
    } finally {
        c1.disconnect();
        c2.disconnect();
    }
});

test('multiplayer_guess ignores null or non-object payloads without crashing', { timeout: 15000 }, async () => {
    const token = await makeToken('nullpayloaduser');
    const c1 = await connect(token);

    try {
        c1.emit('multiplayer_guess', null);
        c1.emit('multiplayer_guess', 'not-an-object');
        c1.emit('multiplayer_guess', 42);

        // Verify socket is still alive and responsive after malformed payloads.
        const resultPromise = waitFor(c1, 'guess_result', 3000);
        c1.emit('multiplayer_guess', { gameId: 'nonexistent', letter: 'A', tileNumber: 1 });
        const result = await resultPromise;
        assert.equal(result.correct, false);
    } finally {
        c1.disconnect();
    }
});

test('matchmaking does not pair two sockets with the same username', { timeout: 20000 }, async () => {
    const tokenSame = await makeToken('selfmatchuser');
    const tokenOther = await makeToken('otherqueueuser');
    const c1 = await connect(tokenSame);
    const c2 = await connect(tokenSame);
    let c3;

    try {
        let matched = false;
        const onMatch = () => { matched = true; };
        c1.on('match found', onMatch);
        c2.on('match found', onMatch);

        c1.emit('addmatch');
        c2.emit('addmatch');
        await new Promise(r => setTimeout(r, 400));
        assert.equal(matched, false, 'same username must not be matched against itself');

        c1.off('match found', onMatch);
        c2.off('match found', onMatch);

        // When a distinct user joins, one of the queued sockets pairs with them.
        c3 = await connect(tokenOther);
        const found1 = waitFor(c1, 'match found', 5000);
        const found3 = waitFor(c3, 'match found', 5000);
        c3.emit('addmatch');
        const [m1, m3] = await Promise.all([found1, found3]);
        assert.equal(m1.opponentname, 'otherqueueuser');
        assert.equal(m3.opponentname, 'selfmatchuser');
    } finally {
        c1.disconnect();
        c2.disconnect();
        if (c3) c3.disconnect();
    }
});

test('socket handshake rejects JWTs signed with non-HS256 algorithms', { timeout: 15000 }, async () => {
    const jwt = require('jsonwebtoken');
    const hs384Token = jwt.sign(
        { username: 'alguser', userId: '12345', playerId: 12345 },
        process.env.JWT_SECRET,
        { algorithm: 'HS384', expiresIn: '1h' }
    );

    await assert.rejects(() => connect(hs384Token), /Invalid token/);
});
