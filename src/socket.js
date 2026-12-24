const jwt = require('jsonwebtoken');
const logger = require('./logger');
const { JWT_SECRET } = require('./config');
const { User, Message } = require('./models');
const { getPhraseForLevel, getPositionNumbers, getSpacePositions, formatTime, generateSessionId, generateLettermap } = require('./gameLogic');
const { getHintsForPhrase, formatHintsForClient } = require('./hints');
const { tokenFromCookieHeader } = require('./auth');

function initSocket(httpServer, corsOrigin) {
    const { Server } = require('socket.io');
    const io = new Server(httpServer, { cors: { origin: corsOrigin, methods: ['GET', 'POST'] } });

    const matchmakingQueue = [];
    const activeMultiplayerGames = new Map();

    // Per-socket chat throttle (HTTP rate limiting does not cover socket events).
    const CHAT_MAX_MESSAGES = 5;
    const CHAT_WINDOW_MS = 10_000;
    const chatTimestamps = new Map(); // socketId -> number[] (ms timestamps)

    const MATCHMAKING_TIMEOUT_MS = 60_000;
    const GAME_STALL_MS = 120_000;

    io.use((socket, next) => {
        const token =
            socket.handshake.auth?.token ||
            tokenFromCookieHeader(socket.handshake.headers.cookie);

        if (!token) {
            return next(new Error("Authentication required"));
        }

        try {
            const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

            // Strict validation
            if (!decoded.username || !decoded.userId) {
                return next(new Error("Invalid token payload"));
            }

            socket.user = decoded;
            next();
        } catch {
            return next(new Error("Invalid token"));
        }
    });

    // Ends any active multiplayer game for this socket and notifies the
    // opponent. Shared by disconnect and the explicit leave_game event
    // (sent when a player backs out to the menu mid-match).
    function endGameForSocket(socket) {
        for (const [gameId, game] of activeMultiplayerGames) {
            if (game.player1.socketId === socket.id || game.player2.socketId === socket.id) {
                const opponent = game.player1.socketId === socket.id ? game.player2 : game.player1;
                io.to(opponent.socketId).emit('opponent_disconnected', {
                    message: 'Your opponent disconnected'
                });
                activeMultiplayerGames.delete(gameId);
            }
        }
    }

    io.on("connection", (socket) => {
        logger.info(`🔌 User connected: ${socket.user.username}`);
    
        Message.find().sort({ timestamp: -1 }).limit(50)
            .then(messages => {
                socket.emit('load messages', messages.reverse());
            })
            .catch(err => logger.error('Error loading messages:', err));
    
        socket.on('new message', async (data) => {
            try {
                const text = typeof data?.message === 'string' ? data.message.trim() : '';
                if (!text || text.length > 500) return;

                const now = Date.now();
                const recent = (chatTimestamps.get(socket.id) || []).filter(t => now - t < CHAT_WINDOW_MS);
                if (recent.length >= CHAT_MAX_MESSAGES) return; // drop silently
                recent.push(now);
                chatTimestamps.set(socket.id, recent);
                const message = new Message({
                    user: socket.user.username,
                    message: text
                });
                await message.save();
                io.emit('new message', {
                    user: socket.user.username,
                    message: text,
                    timestamp: message.timestamp
                });
            } catch (error) {
                logger.error('Error saving message:', error);
            }
        });
    
        socket.on('addmatch', () => {
            const existing = matchmakingQueue.findIndex(u => u.socketId === socket.id);
            if (existing !== -1) {
                matchmakingQueue.splice(existing, 1);
            }
        
            matchmakingQueue.push({
                socketId: socket.id,
                username: socket.user.username,
                joinedAt: Date.now()
            });
        
            logger.info(`🎮 ${socket.user.username} added to matchmaking`);
            findMatches();
        });
    
        socket.on('leave_game', () => {
            endGameForSocket(socket);
        });

        socket.on('dcmatch', () => {
            const index = matchmakingQueue.findIndex(u => u.socketId === socket.id);
            if (index !== -1) {
                matchmakingQueue.splice(index, 1);
                logger.info(`👋 ${socket.user.username} removed from matchmaking`);
            }
        });
    
        socket.on('multiplayer_guess', async (data) => {
            if (!data || typeof data !== 'object') return;
            const { gameId, letter, tileNumber } = data;
            const game = activeMultiplayerGames.get(gameId);
        
            if (!game || game.finished) {
                socket.emit('guess_result', { 
                    correct: false, 
                    error: 'Game not found or finished' 
                });
                return;
            }
        
            let player = null;
            let playerKey = null;
            if (game.player1.socketId === socket.id) {
                player = game.player1;
                playerKey = 'player1';
            } else if (game.player2.socketId === socket.id) {
                player = game.player2;
                playerKey = 'player2';
            } else {
                return;
            }

            game.lastActivity = Date.now();

            const normalizedLetter = String(letter || '').toUpperCase();
            if (!/^[A-Z]$/.test(normalizedLetter)) {
                socket.emit('guess_result', { correct: false, letter: normalizedLetter, message: 'Invalid letter' });
                return;
            }

            // Validate against the specific tile entered (see /api/game/guess).
            const phrase = game.phrase;
            const letterByTile = Object.fromEntries(
                Object.entries(generateLettermap(phrase)).map(([ch, num]) => [num, ch])
            );
            const tile = Number(tileNumber);
            const expectedLetter = letterByTile[tile];
            if (!expectedLetter) {
                socket.emit('guess_result', { correct: false, letter: normalizedLetter, message: 'Invalid tile' });
                return;
            }

            const positions = [];
            for (let i = 0; i < phrase.length; i++) {
                if (phrase[i].toUpperCase() === expectedLetter) {
                    positions.push(i);
                }
            }

            player.attempts = player.attempts || [];
            const attemptKey = `${tile}:${normalizedLetter}`;

            if (normalizedLetter === expectedLetter && player.guessedLetters.includes(normalizedLetter)) {
                socket.emit('guess_result', {
                    correct: true,
                    alreadyGuessed: true,
                    letter: normalizedLetter,
                    positions,
                    message: 'Tile already solved'
                });
                return;
            }

            if (player.attempts.includes(attemptKey)) {
                socket.emit('guess_result', {
                    correct: false,
                    alreadyGuessed: true,
                    letter: normalizedLetter,
                    positions: [],
                    message: 'Already tried this letter on this tile'
                });
                return;
            }

            if (normalizedLetter !== expectedLetter) {
                player.attempts.push(attemptKey);
                socket.emit('guess_result', {
                    correct: false,
                    letter: normalizedLetter,
                    message: 'Wrong letter for this tile!'
                });
                return;
            }

            player.guessedLetters.push(normalizedLetter);
            player.attempts.push(attemptKey);
            player.progress += positions.length;
        
            const totalLetters = phrase.replace(/ /g, '').length;
            if (player.progress === totalLetters) {
                player.completed = true;
                game.finished = true;
            
                const winner = player;
                const loser = playerKey === 'player1' ? game.player2 : game.player1;
            
                // Update MMR
                const winnerUser = await User.findOne({ username: winner.username });
                const loserUser = await User.findOne({ username: loser.username });
            
                if (winnerUser && loserUser) {
                    winnerUser.MMR += 25;
                    winnerUser.bestWS += 1;
                    if (loserUser.MMR > 0) {
                        loserUser.MMR = Math.max(0, loserUser.MMR - 25);
                    }
                    loserUser.bestWS = 0;
                    await winnerUser.save();
                    await loserUser.save();
                }
            
                io.to(loser.socketId).emit('loser', { 
                    winner: winner.username,
                    phrase: phrase,
                    explanation: game.explanation
                });
            
                io.to(winner.socketId).emit('winner', { 
                    phrase: phrase,
                    explanation: game.explanation,
                    time: formatTime(Math.floor((Date.now() - game.startTime) / 1000))
                });
            
                activeMultiplayerGames.delete(gameId);
                logger.info(`🏆 ${winner.username} won against ${loser.username}`);
            }
        
            socket.emit('guess_result', {
                correct: true,
                letter: normalizedLetter,
                positions,
                progress: player.progress,
                total: totalLetters,
                completed: player.completed
            });
        });
    
        socket.on("disconnect", async () => {
            logger.info(`👋 User disconnected: ${socket.user.username}`);
            chatTimestamps.delete(socket.id);

            const index = matchmakingQueue.findIndex(u => u.socketId === socket.id);
            if (index !== -1) {
                matchmakingQueue.splice(index, 1);
            }
        
            endGameForSocket(socket);
        
            try {
                await User.findOneAndUpdate(
                    { username: socket.user.username },
                    { online: false, socketId: '0' }
                );
            } catch (error) {
                logger.error('Error updating user status:', error);
            }
        });
    });

    function findMatches() {
        const now = Date.now();

        // Expire stale matchmaking entries.
        for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
            if (now - matchmakingQueue[i].joinedAt > MATCHMAKING_TIMEOUT_MS) {
                const [expired] = matchmakingQueue.splice(i, 1);
                io.to(expired.socketId).emit('matchmaking_timeout', {
                    message: 'No opponent found. Please try again.'
                });
            }
        }

        // Expire stalled games (no guesses within the window).
        for (const [gameId, game] of activeMultiplayerGames) {
            if (!game.finished && now - (game.lastActivity || game.startTime) > GAME_STALL_MS) {
                io.to(game.player1.socketId).emit('match_timeout', { gameId });
                io.to(game.player2.socketId).emit('match_timeout', { gameId });
                activeMultiplayerGames.delete(gameId);
                logger.info(`⏱️ Match ${gameId} timed out (stalled)`);
            }
        }

        while (matchmakingQueue.length >= 2) {
            const opponentIndex = matchmakingQueue.findIndex(
                (u, idx) => idx > 0 && u.username !== matchmakingQueue[0].username
            );
            if (opponentIndex === -1) break;

            const [user2] = matchmakingQueue.splice(opponentIndex, 1);
            const user1 = matchmakingQueue.shift();
        
            const phrase = getPhraseForLevel(1);
            const gameId = generateSessionId();
        
            const gameData = {
                gameId,
                phrase: phrase.phrase,
                explanation: phrase.explanation,
                player1: {
                    socketId: user1.socketId,
                    username: user1.username,
                    guessedLetters: [],
                    progress: 0,
                    completed: false
                },
                player2: {
                    socketId: user2.socketId,
                    username: user2.username,
                    guessedLetters: [],
                    progress: 0,
                    completed: false
                },
                startTime: Date.now(),
                lastActivity: Date.now(),
                finished: false
            };
        
            activeMultiplayerGames.set(gameId, gameData);
        
            const gameInfo = {
                gameId,
                opponentname: user2.username,
                opponentSocketId: user2.socketId,
                phraseLength: phrase.phrase.length,
                spaces: getSpacePositions(phrase.phrase),
                positionNumbers: getPositionNumbers(phrase.phrase),
                hints: formatHintsForClient(phrase.phrase, getHintsForPhrase(phrase.phrase, 10))
            };
        
            io.to(user1.socketId).emit('match found', {
                ...gameInfo,
                opponentname: user2.username
            });
        
            io.to(user2.socketId).emit('match found', {
                ...gameInfo,
                opponentname: user1.username,
                opponentSocketId: user1.socketId
            });
        
            logger.info(`🎯 Match found: ${user1.username} vs ${user2.username}`);
        }
    }

        const matchmakingTimer = setInterval(findMatches, 3000);
        httpServer.on('close', () => clearInterval(matchmakingTimer));
    return io;
}

module.exports = { initSocket };
