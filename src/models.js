const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true },
    password: { type: String, required: true },
    // Was set at registration but missing here, so it was silently dropped by Mongoose.
    playerId: { type: Number },
    socketId: { type: String, default: '0' },
    online: { type: Boolean, default: false },
    bestTime: { type: String, default: null },
    bestWS: { type: Number, default: 0 },
    MMR: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now }
});

const GameSessionSchema = new mongoose.Schema({
    sessionId: { type: String, unique: true },
    username: String,
    level: { type: Number, default: 1 },
    hearts: { type: Number, default: 5 },
    currentPhrase: String,
    currentExplanation: String,
    currentSource: String,
    guessedLetters: [String],
    attemptedGuesses: [String],
    usedPhrases: [String],
    startTime: Date,
    lastActivity: Date,
    completed: { type: Boolean, default: false },
    score: { type: Number, default: 0 },
    timeTaken: { type: Number, default: 0 }
});

const MessageSchema = new mongoose.Schema({
    user: String,
    message: String,
    timestamp: { type: Date, default: Date.now }
});

const User = mongoose.model('User', UserSchema);
const GameSession = mongoose.model('GameSession', GameSessionSchema);
const Message = mongoose.model('Message', MessageSchema);

module.exports = { User, GameSession, Message };
