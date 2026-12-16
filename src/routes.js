const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const logger = require('./logger');
const { JWT_SECRET } = require('./config');
const { verifyToken } = require('./auth');
const { User, GameSession, Message } = require('./models');
const { getPhraseForLevel, getPositionNumbers, getSpacePositions, formatTime, timeToSeconds, isLevelSolved, generateSessionId, generateLettermap } = require('./gameLogic');
const { getHintsForPhrase, formatHintsForClient, getHintStatus } = require('./hints');

// Precomputed bcrypt hash of a random throwaway password. Login compares
// against this when the username doesn't exist, so response timing doesn't
// reveal whether an account exists.
const DUMMY_PASSWORD_HASH = '$2b$10$IPDRjZ7GmPeLi4THw5N1zO2f4FHrKkin7FTGr4lLFpMO/k14eQF02';

// Serialize guess/complete handling per game session: concurrent requests
// would otherwise read-modify-save the same document and silently lose
// heart/score updates (rapid typing across tiles).
const sessionQueues = new Map();
function enqueueSessionTask(sessionId, task) {
    const prev = sessionQueues.get(sessionId) || Promise.resolve();
    const run = prev.then(task, task);
    const tail = run.then(() => {}, () => {});
    sessionQueues.set(sessionId, tail);
    tail.then(() => {
        if (sessionQueues.get(sessionId) === tail) sessionQueues.delete(sessionId);
    });
    return run;
}

function registerRoutes(app) {
    // ==================== AUTHENTICATION ROUTES ====================

    app.post('/register', async (req, res) => {
        try {
            const { username, password } = req.body;
        
            if (!username || !password) {
                return res.status(400).json({ error: 'Username and password required' });
            }
            // Reject non-string JSON types (e.g. {"$ne": null} operator
            // objects) before they can reach queries or bcrypt.
            if (typeof username !== 'string' || typeof password !== 'string') {
                return res.status(400).json({ error: 'Username and password must be strings' });
            }

            if (username.length < 3) {
                return res.status(400).json({ error: 'Username must be at least 3 characters' });
            }
            if (password.length < 10) {
                return res.status(400).json({ error: 'Password must be at least 10 characters' });
            }

            // Letters/digits/_/./- only — blocks markup injection via usernames
            // (the leaderboard renders usernames) and keeps names predictable.
            if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) {
                return res.status(400).json({ error: 'Username must be 3-20 characters: letters, digits, underscore, dot or hyphen' });
            }
            if (password.length > 72) {
                return res.status(400).json({ error: 'Password is too long (max 72 characters)' });
            }
        
            const existingUser = await User.findOne({ username });
            if (existingUser) {
                return res.status(400).json({ error: 'Username already exists' });
            }
        
            const hashedPassword = await bcrypt.hash(password, 10);
        
            const user = new User({
                username,
                password: hashedPassword,
                playerId: crypto.randomInt(10000, 99999)
            });
        
            await user.save();
        
            res.status(201).json({ message: 'Registration successful' });
        } catch (error) {
            // Race: another request registered the same username between the
            // existence check and save() — the unique index rejects with 11000.
            if (error && error.code === 11000) {
                return res.status(400).json({ error: 'Username already exists' });
            }
            logger.error('Registration error:', error);
            res.status(500).json({ error: 'Server error' });
        }
    });

    app.post('/login', async (req, res) => {
        try {
            const { username, password } = req.body;
        
            if (!username || !password) {
                return res.status(400).json({ error: 'Username and password required' });
            }
            if (typeof username !== 'string' || typeof password !== 'string') {
                return res.status(400).json({ error: 'Username and password must be strings' });
            }

            const user = await User.findOne({ username });

            // Always run a bcrypt compare (against a dummy hash when the user
            // doesn't exist) so timing doesn't reveal account existence.
            const validPassword = await bcrypt.compare(password, user ? user.password : DUMMY_PASSWORD_HASH);
            if (!user || !validPassword) {
                return res.status(401).json({ error: 'Invalid username or password' });
            }
        
            const token = jwt.sign(
                { 
                    username: user.username,
                    userId: user._id,
                    playerId: user.playerId
                },
                JWT_SECRET,
                { expiresIn: '24h' }
            );
        
            // httpOnly cookie is the browser session mechanism; the token in
            // the body remains for non-browser API clients (Bearer fallback).
            res.cookie('authToken', token, {
                httpOnly: true,
                sameSite: 'lax',
                secure: process.env.NODE_ENV === 'production',
                maxAge: 24 * 60 * 60 * 1000,
                path: '/',
            });
            // Readable marker so the client knows a session likely exists
            // and only then calls /api/auth/validate (avoids a doomed 401
            // request + console noise on every first visit).
            res.cookie('authSession', '1', {
                sameSite: 'lax',
                secure: process.env.NODE_ENV === 'production',
                maxAge: 24 * 60 * 60 * 1000,
                path: '/',
            });

            res.json({
                success: true,
                token: token,
                username: user.username,
                playerId: user.playerId
            });
        } catch (error) {
            logger.error('Login error:', error);
            res.status(500).json({ error: 'Server error' });
        }
    });

    app.post('/logout', (req, res) => {
        res.clearCookie('authToken', { path: '/' });
        res.clearCookie('authSession', { path: '/' });
        res.json({ success: true });
    });

    // ==================== AUTH VALIDATION ROUTE ====================

    app.get('/api/auth/validate', verifyToken, (req, res) => {
        res.json({
            valid: true,
            username: req.user.username,
            userId: req.user.userId,
            playerId: req.user.playerId
        });
    });

    // ==================== GAME ROUTES ====================

    app.post('/api/game/start', verifyToken, async (req, res) => {
        try {
            const username = req.user.username;
            const user = await User.findOne({ username });
            if (!user) {
                return res.status(401).json({ error: 'User not found' });
            }
        
            const phraseData = getPhraseForLevel(1);
        
            const sessionId = generateSessionId();
            const session = new GameSession({
                sessionId,
                username,
                level: 1,
                hearts: 5,
                currentPhrase: phraseData.phrase,
                currentExplanation: phraseData.explanation,
                currentSource: phraseData.source || null,
                guessedLetters: [],
                usedPhrases: [phraseData.phrase],
                startTime: new Date(),
                lastActivity: new Date(),
                score: 0
            });
        
            await session.save();
        
            // Get hints for the phrase
            const hints = getHintsForPhrase(phraseData.phrase, 10);
        
            // NOTE: the phrase and its explanation are deliberately NOT sent.
            // The client only gets tile numbers; all letter validation happens
            // server-side via POST /api/game/guess.
            res.json({
                sessionId,
                level: 1,
                hearts: 5,
                phraseLength: phraseData.phrase.length,
                spaces: getSpacePositions(phraseData.phrase),
                positionNumbers: getPositionNumbers(phraseData.phrase),
                totalLevels: 10,
                hints: formatHintsForClient(phraseData.phrase, hints)
            });
        } catch (error) {
            logger.error('Error starting game:', error);
            res.status(500).json({ error: 'Failed to start game' });
        }
    });

    // Resume state for a saved solo session (page reload recovery).
    // Never includes the phrase/explanation — same rules as game/start.
    app.get('/api/game/session/:sessionId', verifyToken, async (req, res) => {
        try {
            const session = await GameSession.findOne({ sessionId: req.params.sessionId, username: req.user.username });
            if (!session || session.completed) {
                return res.status(404).json({ error: 'Session not found' });
            }
            if (Date.now() - session.lastActivity > 15 * 60 * 1000) {
                await GameSession.deleteOne({ sessionId: session.sessionId });
                return res.status(404).json({ error: 'Session expired' });
            }

            const lettermap = generateLettermap(session.currentPhrase);
            const solvedTiles = Object.entries(lettermap)
                .filter(([letter]) => session.guessedLetters.includes(letter))
                .map(([letter, number]) => ({ letter, number }));

            res.json({
                sessionId: session.sessionId,
                level: session.level,
                hearts: session.hearts,
                score: session.score,
                startTime: session.startTime,
                phraseLength: session.currentPhrase.length,
                spaces: getSpacePositions(session.currentPhrase),
                positionNumbers: getPositionNumbers(session.currentPhrase),
                solvedTiles,
                hints: formatHintsForClient(session.currentPhrase, getHintsForPhrase(session.currentPhrase, 10)),
            });
        } catch (error) {
            logger.error('Error resuming game:', error);
            res.status(500).json({ error: 'Failed to resume game' });
        }
    });

    app.post('/api/game/guess', verifyToken, (req, res) => {
        const sessionId = req.body?.sessionId;
        if (typeof sessionId !== 'string' || !sessionId) {
            return res.status(400).json({ error: 'Missing required fields' });
        }
        return enqueueSessionTask(sessionId, async () => {
        try {
            const { letter, tileNumber } = req.body;
            const username = req.user.username;
        
            if (typeof sessionId !== 'string' || !sessionId || !letter) {
                return res.status(400).json({ error: 'Missing required fields' });
            }
        
            const session = await GameSession.findOne({ sessionId, username });
            if (!session) {
                return res.status(404).json({ error: 'Session not found' });
            }
        
            if (session.completed) {
                return res.status(400).json({ error: 'Game already completed' });
            }
        
            if (Date.now() - session.lastActivity > 15 * 60 * 1000) {
                await GameSession.deleteOne({ sessionId });
                return res.status(401).json({ error: 'Session expired' });
            }
        
            const normalizedLetter = String(letter).toUpperCase();
            if (!/^[A-Z]$/.test(normalizedLetter)) {
                return res.status(400).json({ error: 'Letter must be a single A-Z character' });
            }

            // Guesses are validated for the specific tile entered, not just
            // "letter exists somewhere in the phrase" — otherwise a letter
            // that's correct elsewhere would be stamped onto this tile.
            const phrase = session.currentPhrase;
            const letterByTile = Object.fromEntries(
                Object.entries(generateLettermap(phrase)).map(([ch, num]) => [num, ch])
            );
            const tile = Number(tileNumber);
            const expectedLetter = letterByTile[tile];
            if (!expectedLetter) {
                return res.status(400).json({ error: 'Invalid tileNumber' });
            }

            const positions = [];
            for (let i = 0; i < phrase.length; i++) {
                if (phrase[i].toUpperCase() === expectedLetter) {
                    positions.push(i);
                }
            }

            session.attemptedGuesses = session.attemptedGuesses || [];
            const attemptKey = `${tile}:${normalizedLetter}`;

            // Already solved this tile (letter was guessed correctly for it).
            if (normalizedLetter === expectedLetter && session.guessedLetters.includes(normalizedLetter)) {
                return res.json({
                    correct: true,
                    alreadyGuessed: true,
                    hearts: session.hearts,
                    score: session.score,
                    gameOver: false,
                    positions,
                    levelComplete: isLevelSolved(session),
                    message: 'Tile already solved'
                });
            }

            // Same wrong letter tried on this tile before — don't drain hearts again.
            if (session.attemptedGuesses.includes(attemptKey)) {
                return res.json({
                    correct: false,
                    alreadyGuessed: true,
                    hearts: session.hearts,
                    score: session.score,
                    gameOver: false,
                    positions: [],
                    message: 'Already tried this letter on this tile'
                });
            }

            if (normalizedLetter !== expectedLetter) {
                session.attemptedGuesses.push(attemptKey);
                session.hearts--;
                session.lastActivity = new Date();
                await session.save();
            
                if (session.hearts === 0) {
                    await GameSession.deleteOne({ sessionId });
                    return res.json({
                        correct: false,
                        gameOver: true,
                        hearts: 0,
                        phrase: phrase,
                        explanation: session.currentExplanation,
                        source: session.currentSource || null
                    });
                }
            
                return res.json({
                    correct: false,
                    hearts: session.hearts,
                    gameOver: false,
                    positions: []
                });
            }
        
            session.guessedLetters.push(normalizedLetter);
            session.attemptedGuesses.push(attemptKey);
            session.score += 10 * positions.length;
            session.lastActivity = new Date();
            await session.save();
        
            return res.json({
                correct: true,
                hearts: session.hearts,
                gameOver: false,
                positions: positions,
                score: session.score,
                levelComplete: isLevelSolved(session)
            });
        
        } catch (error) {
            logger.error('Error processing guess:', error);
            res.status(500).json({ error: 'Failed to process guess' });
        }
        });
    });

    // ==================== COMPLETE LEVEL ROUTE ====================

    app.post('/api/game/complete', verifyToken, (req, res) => {
        const sessionId = req.body?.sessionId;
        if (typeof sessionId !== 'string' || !sessionId) {
            return res.status(400).json({ error: 'Missing session ID' });
        }
        return enqueueSessionTask(sessionId, async () => {
        try {
            const username = req.user.username;
        
            if (typeof sessionId !== 'string' || !sessionId) {
                return res.status(400).json({ error: 'Missing session ID' });
            }
        
            const session = await GameSession.findOne({ sessionId, username });
            if (!session) {
                return res.status(404).json({ error: 'Session not found' });
            }
        
            if (session.completed) {
                return res.status(400).json({ error: 'Game already completed' });
            }

            // Verify the level was actually solved before advancing/awarding.
            // Without this, calling /complete repeatedly farmed levels and MMR.
            if (!isLevelSolved(session)) {
                return res.status(400).json({ error: 'Level is not complete yet' });
            }
            const completedExplanation = session.currentExplanation;
            const completedSource = session.currentSource || null;

            const nextLevel = session.level + 1;
            const bonus = 50;
            session.score += bonus;
        
            if (nextLevel > 10) {
                // Game complete!
                session.completed = true;
                session.timeTaken = Math.floor((Date.now() - session.startTime) / 1000);
                await session.save();
            
                const formattedTime = formatTime(session.timeTaken);
            
                // Save to leaderboard
                const user = await User.findOne({ username });
                if (user) {
                    // Compare numerically — string comparison only worked by accident of zero-padding.
                    const previousBest = user.bestTime ? timeToSeconds(user.bestTime) : null;
                    if (previousBest === null || session.timeTaken < previousBest) {
                        user.bestTime = formattedTime;
                    }
                    const mmrIncrease = Math.max(0, 100 - session.timeTaken) + Math.floor(session.score / 10);
                    user.MMR += mmrIncrease;
                    await user.save();
                }
            
                await GameSession.deleteOne({ sessionId });
            
                return res.json({
                    success: true,
                    levelComplete: true,
                    gameComplete: true,
                    score: session.score,
                    timeTaken: formattedTime,
                    explanation: completedExplanation,
                    source: completedSource
                });
            }
        
            // Get next phrase (shuffle-bag: don't repeat phrases used this run)
            const usedPhrases = session.usedPhrases || [];
            const nextPhrase = getPhraseForLevel(nextLevel, usedPhrases);

            // Update session with new level data
            session.level = nextLevel;
            session.currentPhrase = nextPhrase.phrase;
            session.currentExplanation = nextPhrase.explanation;
            session.currentSource = nextPhrase.source || null;
            session.guessedLetters = [];
            session.attemptedGuesses = [];
            session.usedPhrases = [...usedPhrases, nextPhrase.phrase];
            session.lastActivity = new Date();
            await session.save();
        
            // Get hints for next phrase
            const hints = getHintsForPhrase(nextPhrase.phrase, 10);
        
            logger.info('✅ Level complete! Advancing to level:', nextLevel);
        
            return res.json({
                success: true,
                levelComplete: true,
                gameComplete: false,
                nextLevel: nextLevel,
                positionNumbers: getPositionNumbers(nextPhrase.phrase),
                phraseLength: nextPhrase.phrase.length,
                spaces: getSpacePositions(nextPhrase.phrase),
                explanation: completedExplanation,
                source: completedSource,
                hints: formatHintsForClient(nextPhrase.phrase, hints),
                score: session.score,
                hearts: session.hearts
            });
        
        } catch (error) {
            logger.error('Error completing level:', error);
            res.status(500).json({ error: 'Failed to complete level' });
        }
        });
    });

    app.post('/api/game/restart', verifyToken, async (req, res) => {
        try {
            const { sessionId } = req.body;
            const username = req.user.username;
        
            if (typeof sessionId === 'string' && sessionId) {
                await GameSession.deleteOne({ sessionId, username });
            }
        
            res.json({ success: true });
        } catch (error) {
            logger.error('Error restarting game:', error);
            res.status(500).json({ error: 'Failed to restart game' });
        }
    });

    // ==================== LEADERBOARD ROUTES ====================

    app.get('/api/leaderboard', async (req, res) => {
        try {
            const users = await User.find({}, 'username bestTime bestWS MMR -_id')
                .sort({ MMR: -1 })
                .limit(50);
        
            res.json(users);
        } catch (error) {
            logger.error('Error fetching leaderboard:', error);
            res.status(500).json({ error: 'Failed to fetch leaderboard' });
        }
    });

    // ==================== HINT ROUTES ====================

    // Hints are derived from the server-side session phrase, never from a
    // client-supplied phrase (which forced the client to know the answer).
    app.post('/api/hints', verifyToken, async (req, res) => {
        try {
            const { sessionId } = req.body;
            if (typeof sessionId !== 'string' || !sessionId) {
                return res.status(400).json({ error: 'Missing session ID' });
            }
            const session = await GameSession.findOne({ sessionId, username: req.user.username });
            if (!session) {
                return res.status(404).json({ error: 'Session not found' });
            }
            const hints = getHintsForPhrase(session.currentPhrase, 10);
            res.json({
                success: true,
                hints: formatHintsForClient(session.currentPhrase, hints),
                phraseLength: session.currentPhrase.length,
                spaces: getSpacePositions(session.currentPhrase),
                positionNumbers: getPositionNumbers(session.currentPhrase)
            });
        } catch (error) {
            logger.error('Error getting hints:', error);
            res.status(500).json({ error: 'Failed to get hints' });
        }
    });

    app.get('/api/hints/status', (req, res) => {
        res.json({
            ...getHintStatus(),
            loading: !getHintStatus().hintsLoaded
        });
    });

    // ==================== MESSAGE ROUTES ====================

    app.get('/api/messages', verifyToken, async (req, res) => {
        try {
            const messages = await Message.find()
                .sort({ timestamp: -1 })
                .limit(50);
            res.json(messages.reverse());
        } catch (error) {
            logger.error('Error fetching messages:', error);
            res.status(500).json({ error: 'Failed to fetch messages' });
        }
    });
}

module.exports = { registerRoutes };
