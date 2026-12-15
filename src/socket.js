const jwt = require('jsonwebtoken');
const logger = require('./logger');
const { JWT_SECRET } = require('./config');
const { User, Message } = require('./models');
const { getPhraseForLevel, getPositionNumbers, getSpacePositions, formatTime, generateSessionId } = require('./gameLogic');
const { getHintsForPhrase, formatHintsForClient } = require('./hints');

function initSocket(httpServer, corsOrigin) {
    const { Server } = require('socket.io');
    const io = new Server(httpServer, { cors: { origin: corsOrigin, methods: ['GET', 'POST'] } });

    const matchmakingQueue = [];
    const activeMultiplayerGames = new Map();

    io.use((socket, next) => {
        const token = socket.handshake.auth?.token;

        if (!token) {
            return next(new Error("Authentication required"));
        }

        try {
            const decoded = jwt.verify(token, JWT_SECRET);

            // Strict validation
            if (!decoded.username || !decoded.userId) {
                return next(new Error("Invalid token payload"));
            }

            socket.user = decoded;
            next();
        } catch (error) {
            return next(new Error("Invalid token"));
        }
    });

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
    
        socket.on('dcmatch', () => {
            const index = matchmakingQueue.findIndex(u => u.socketId === socket.id);
            if (index !== -1) {
                matchmakingQueue.splice(index, 1);
                logger.info(`👋 ${socket.user.username} removed from matchmaking`);
            }
        });
    
        socket.on('multiplayer_guess', async (data) => {
            const { gameId, letter } = data;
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
        
            const normalizedLetter = String(letter || '').toUpperCase();
            if (!/^[A-Z]$/.test(normalizedLetter)) {
                socket.emit('guess_result', { correct: false, letter: normalizedLetter, message: 'Invalid letter' });
                return;
            }
            if (player.guessedLetters.includes(normalizedLetter)) {
                socket.emit('guess_result', {
                    correct: game.phrase.toUpperCase().includes(normalizedLetter),
                    alreadyGuessed: true,
                    letter: normalizedLetter,
                    positions: [],
                    message: 'Already guessed'
                });
                return;
            }
        
            const phrase = game.phrase;
            const positions = [];
            let correct = false;
        
            for (let i = 0; i < phrase.length; i++) {
                if (phrase[i].toUpperCase() === normalizedLetter) {
                    positions.push(i);
                    correct = true;
                }
            }
        
            if (!correct) {
                player.guessedLetters.push(normalizedLetter);
                socket.emit('guess_result', {
                    correct: false,
                    letter: normalizedLetter,
                    message: 'Wrong letter!'
                });
                return;
            }
        
            player.guessedLetters.push(normalizedLetter);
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
        
            const index = matchmakingQueue.findIndex(u => u.socketId === socket.id);
            if (index !== -1) {
                matchmakingQueue.splice(index, 1);
            }
        
            for (const [gameId, game] of activeMultiplayerGames) {
                if (game.player1.socketId === socket.id || game.player2.socketId === socket.id) {
                    const opponent = game.player1.socketId === socket.id ? game.player2 : game.player1;
                    io.to(opponent.socketId).emit('opponent_disconnected', {
                        message: 'Your opponent disconnected'
                    });
                    activeMultiplayerGames.delete(gameId);
                }
            }
        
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
        while (matchmakingQueue.length >= 2) {
            const user1 = matchmakingQueue.shift();
            const user2 = matchmakingQueue.shift();
        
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
