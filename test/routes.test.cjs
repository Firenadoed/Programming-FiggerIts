// Integration tests for the HTTP routes, running the real server against
// the in-memory Mongoose double (test/helpers/fakeMongoose.cjs).
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.MONGODB_URI = 'mongodb://fake-for-tests';
process.env.PORT = '0';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { install } = require('./helpers/fakeMongoose.cjs');
const { generateLettermap } = require('../src/gameLogic');

const stores = install();
const { start } = require('../src/server');

let server;
let base;
let auth;
let sessionId;

before(async () => {
    server = start(0);
    await new Promise(resolve => server.httpServer.once('listening', resolve));
    base = `http://127.0.0.1:${server.httpServer.address().port}`;
});

after(async () => {
    await server.close();
});

// node:http with agent:false (Connection: close per request) so no pooled
// keep-alive sockets keep the test process alive after the server closes.
const http = require('node:http');

function request(method, path, body, headers = {}) {
    return new Promise((resolve, reject) => {
        const payload = body === undefined ? null : JSON.stringify(body);
        const req = http.request(
            base + path,
            {
                method,
                agent: false,
                headers: {
                    ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
                    ...headers,
                },
            },
            res => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => {
                    const text = Buffer.concat(chunks).toString();
                    resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
                });
            }
        );
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

function post(path, body, headers) {
    return request('POST', path, body, headers);
}

function get(path, headers) {
    return request('GET', path, undefined, headers);
}

test('register rejects passwords shorter than 10 characters', async () => {
    const res = await post('/register', { username: 'shortpwuser', password: 'short1' });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /at least 10 characters/);
});

test('register rejects duplicate usernames', async () => {
    let res = await post('/register', { username: 'dupuser1', password: 'password123' });
    assert.equal(res.status, 201);
    res = await post('/register', { username: 'dupuser1', password: 'password123' });
    assert.equal(res.status, 400);
});

test('login for a nonexistent user still returns 401 (dummy-hash path)', async () => {
    const res = await post('/login', { username: 'nosuchuser99', password: 'password123' });
    assert.equal(res.status, 401);
});

test('register rejects usernames containing markup', async () => {
    const res = await post('/register', { username: '<script>x</script>', password: 'password123' });
    assert.equal(res.status, 400);
});

test('register + login issues a token with a persisted playerId', async () => {
    let res = await post('/register', { username: 'testuser1', password: 'password123' });
    assert.equal(res.status, 201);

    res = await post('/login', { username: 'testuser1', password: 'password123' });
    assert.equal(res.status, 200);
    const login = await res.json();
    assert.ok(login.token);
    assert.ok(login.playerId != null, 'playerId must survive a round trip through the schema');
    auth = { Authorization: `Bearer ${login.token}` };
});

test('game/start never leaks the phrase or explanation', async () => {
    const res = await post('/api/game/start', undefined, auth);
    assert.equal(res.status, 200);
    const data = await res.json();
    sessionId = data.sessionId;
    assert.ok(sessionId);
    assert.equal('phrase' in data, false);
    assert.equal('explanation' in data, false);
    assert.ok(Array.isArray(data.positionNumbers));
    assert.ok(data.hints.every(h => !('word' in h) && Array.isArray(h.letterNumbers)));
});

test('game/complete is blocked before the level is solved', async () => {
    const res = await post('/api/game/complete', { sessionId }, auth);
    assert.equal(res.status, 400);
});

test('wrong guesses cost one heart; repeats are free', async () => {
    const doc = stores.get('GameSession').store.find(d => d.sessionId === sessionId);
    const letters = new Set(doc.currentPhrase.replace(/[^a-zA-Z]/g, '').toUpperCase());
    const wrong = ['Z', 'X', 'Q', 'J'].find(L => !letters.has(L));

    let res = await post('/api/game/guess', { sessionId, letter: wrong, tileNumber: 1 }, auth);
    let g = await res.json();
    assert.equal(g.correct, false);
    assert.equal(g.hearts, 4);

    res = await post('/api/game/guess', { sessionId, letter: wrong, tileNumber: 1 }, auth);
    g = await res.json();
    assert.equal(g.alreadyGuessed, true);
    assert.equal(g.hearts, 4);
});

test('a letter that is in the phrase but wrong for this tile is rejected', async () => {
    const doc = stores.get('GameSession').store.find(d => d.sessionId === sessionId);
    const lettermap = generateLettermap(doc.currentPhrase);
    const byTile = Object.fromEntries(Object.entries(lettermap).map(([ch, num]) => [num, ch]));
    const expectedForTile1 = byTile[1];
    const otherLetter = Object.keys(lettermap).find(L => L !== expectedForTile1);
    assert.ok(otherLetter, 'phrase needs at least two distinct letters');

    const res = await post('/api/game/guess', { sessionId, letter: otherLetter, tileNumber: 1 }, auth);
    const g = await res.json();
    assert.equal(g.correct, false, `${otherLetter} must not be accepted for tile 1 (expected ${expectedForTile1})`);
    assert.equal(g.hearts, 3);
});

test('invalid letters are rejected', async () => {
    const res = await post('/api/game/guess', { sessionId, letter: 'AB', tileNumber: 1 }, auth);
    assert.equal(res.status, 400);
});

test('solving via guesses unlocks completion exactly once', async () => {
    const doc = stores.get('GameSession').store.find(d => d.sessionId === sessionId);
    const phraseLetters = [...new Set(doc.currentPhrase.replace(/[^a-zA-Z]/g, '').toUpperCase())];

    const lettermap = generateLettermap(doc.currentPhrase);
    let solved = false;
    for (const L of phraseLetters) {
        const res = await post('/api/game/guess', { sessionId, letter: L, tileNumber: lettermap[L] }, auth);
        const g = await res.json();
        assert.equal(g.correct, true, `letter ${L} should be correct`);
        assert.ok(Array.isArray(g.positions) && g.positions.length > 0);
        if (g.levelComplete) solved = true;
    }
    assert.ok(solved, 'server should report levelComplete after the final letter');

    let res = await post('/api/game/complete', { sessionId }, auth);
    assert.equal(res.status, 200);
    const comp = await res.json();
    assert.equal(comp.levelComplete, true);
    assert.equal(comp.gameComplete, false);
    assert.equal(comp.nextLevel, 2);
    assert.equal('newPhrase' in comp, false);
    assert.ok(Array.isArray(comp.positionNumbers));

    // Second complete without solving level 2 must fail.
    res = await post('/api/game/complete', { sessionId }, auth);
    assert.equal(res.status, 400);
});

test('session resume returns resumable state without leaking the phrase', async () => {
    const startRes = await post('/api/game/start', undefined, auth);
    const started = await startRes.json();
    const doc = stores.get('GameSession').store.find(d => d.sessionId === started.sessionId);
    const lettermap = generateLettermap(doc.currentPhrase);
    const firstLetter = doc.currentPhrase.replace(/[^a-zA-Z]/g, '')[0].toUpperCase();
    const wrongLetter = 'ZQXJKV'.split('').find(L => !doc.currentPhrase.toUpperCase().includes(L)) || 'Z';

    await post('/api/game/guess', { sessionId: started.sessionId, letter: wrongLetter, tileNumber: 1 }, auth);
    await post('/api/game/guess', { sessionId: started.sessionId, letter: firstLetter, tileNumber: lettermap[firstLetter] }, auth);

    const res = await get(`/api/game/session/${started.sessionId}`, auth);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal('phrase' in data, false);
    assert.equal('explanation' in data, false);
    assert.equal(data.hearts, 4);
    assert.equal(data.level, 1);
    assert.equal(data.positionNumbers.length, doc.currentPhrase.length);
    assert.ok(data.solvedTiles.some(t => t.letter === firstLetter && t.number === lettermap[firstLetter]));

    // Another account cannot resume someone else's session.
    await post('/register', { username: 'otheruser', password: 'password123' });
    const otherLogin = await post('/login', { username: 'otheruser', password: 'password123' });
    const otherAuth = { Authorization: `Bearer ${(await otherLogin.json()).token}` };
    const forbidden = await get(`/api/game/session/${started.sessionId}`, otherAuth);
    assert.equal(forbidden.status, 404);
});

test('concurrent wrong guesses each cost a heart (no lost updates)', async () => {
    const startRes = await post('/api/game/start', undefined, auth);
    const started = await startRes.json();
    const wrongs = ['Z', 'X', 'Q', 'J', 'K'];
    const responses = await Promise.all(wrongs.map(letter =>
        post('/api/game/guess', { sessionId: started.sessionId, letter, tileNumber: 1 }, auth)
            .then(r => r.json())
    ));
    const heartsSeen = responses.map(r => r.hearts).sort((a, b) => a - b);
    assert.deepEqual(heartsSeen, [0, 1, 2, 3, 4]);
    assert.equal(responses.filter(r => r.gameOver).length, 1);
});

test('hints endpoint derives hints from the session, masking words', async () => {
    const res = await post('/api/hints', { sessionId }, auth);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.hints.every(h => !('word' in h) && Array.isArray(h.letterNumbers)));
});

test('messages endpoint requires authentication', async () => {
    const res = await get('/api/messages');
    assert.equal(res.status, 401);
});

test('login sets an httpOnly cookie that authenticates requests; logout clears it', async () => {
    const loginRes = await post('/login', { username: 'testuser1', password: 'password123' });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers['set-cookie'];
    assert.ok(Array.isArray(setCookie) && setCookie.some(c => c.startsWith('authToken=') && c.includes('HttpOnly')),
        `expected httpOnly authToken cookie, got ${JSON.stringify(setCookie)}`);
    assert.ok(setCookie.some(c => c.startsWith('authSession=1')),
        `expected readable authSession marker cookie, got ${JSON.stringify(setCookie)}`);
    const cookie = setCookie[0].split(';')[0];

    const authed = await get('/api/messages', { Cookie: cookie });
    assert.equal(authed.status, 200);

    const out = await post('/logout', undefined, { Cookie: cookie });
    assert.equal(out.status, 200);
    const cleared = out.headers['set-cookie'];
    assert.ok(Array.isArray(cleared) && cleared.some(c => c.startsWith('authToken=') && /Expires=Thu, 01 Jan 1970/.test(c)),
        `expected expired authToken cookie, got ${JSON.stringify(cleared)}`);
    assert.ok(cleared.some(c => c.startsWith('authSession=') && /Expires=Thu, 01 Jan 1970/.test(c)),
        `expected expired authSession cookie, got ${JSON.stringify(cleared)}`);
});

test('failed auth clears stale cookies so the client stops retrying validate', async () => {
    const res = await get('/api/auth/validate', { Cookie: 'authToken=garbage; authSession=1' });
    assert.equal(res.status, 401);
    const cleared = res.headers['set-cookie'];
    assert.ok(Array.isArray(cleared) && cleared.some(c => c.startsWith('authSession=') && /Expires=Thu, 01 Jan 1970/.test(c)),
        `expected authSession cookie cleared, got ${JSON.stringify(cleared)}`);
});

test('non-string JSON types are rejected (NoSQL operator injection)', async () => {
    const res = await post('/login', { username: { $ne: null }, password: 'password123' });
    assert.equal(res.status, 400);
    const reg = await post('/register', { username: 'victimuser', password: { $gt: '' } });
    assert.equal(reg.status, 400);
});

test('malformed cookie encoding yields 401, not a 500', async () => {
    const res = await get('/api/auth/validate', { Cookie: 'authToken=%E0%A4%A; authSession=1' });
    assert.equal(res.status, 401);
});

test('malformed JSON body returns a JSON 400, not an HTML error page', async () => {
    const result = await new Promise((resolve, reject) => {
        const req = http.request(base + '/login', {
            method: 'POST',
            agent: false,
            headers: { 'Content-Type': 'application/json', 'Content-Length': 4 },
        }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }));
        });
        req.on('error', reject);
        req.write('{bad');
        req.end();
    });
    assert.equal(result.status, 400);
    assert.match(result.text, /Invalid JSON/);
});

test('index page ships a CSP that bans inline handlers, and contains none', async () => {
    const res = await get('/');
    assert.equal(res.status, 200);
    const csp = res.headers['content-security-policy'];
    assert.ok(csp, 'expected a Content-Security-Policy header');
    assert.match(csp, /script-src-attr 'none'/);
    assert.match(csp, /connect-src[^;]*ws:/);
    assert.match(csp, /font-src[^;]*fonts\.gstatic\.com/);
    assert.equal(res.text.includes('onclick='), false, 'index.html must not use inline onclick handlers');
    assert.match(res.text, /data-action="startGame"/);
    assert.match(res.text, /id="leaveConfirm"/);
    assert.match(res.text, /<button[^>]*id="databtn"/);
});

test('static cache policy: JS/CSS revalidate, media caches for a day', async () => {
    const js = await get('/index.js');
    assert.equal(js.status, 200);
    assert.match(js.headers['cache-control'] || '', /no-cache/);

    const img = await get('/images/logo.png');
    assert.equal(img.status, 200);
    assert.match(img.headers['cache-control'] || '', /max-age=86400/);
});

test('leaderboard returns registered players', async () => {
    const res = await get('/api/leaderboard');
    assert.equal(res.status, 200);
    const lb = await res.json();
    assert.ok(Array.isArray(lb) && lb.some(u => u.username === 'testuser1'));
});

test('verifyToken rejects JWTs signed with non-HS256 algorithms', async () => {
    const jwt = require('jsonwebtoken');
    const hs384Token = jwt.sign(
        { username: 'testuser1', userId: '12345', playerId: 12345 },
        process.env.JWT_SECRET,
        { algorithm: 'HS384', expiresIn: '1h' }
    );
    const res = await get('/api/auth/validate', { Authorization: `Bearer ${hs384Token}` });
    assert.equal(res.status, 401);
});
