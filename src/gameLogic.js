const crypto = require('node:crypto');
const { getPhrasesSync } = require('./phraseSource');

function generateLettermap(phrase) {
    const lettermap = {};
    const letters = phrase.replace(/ /g, '').toUpperCase().split('');
    letters.forEach(letter => {
        if (!(letter in lettermap)) {
            lettermap[letter] = Object.keys(lettermap).length + 1;
        }
    });
    return lettermap;
}

// Per-position tile numbers (0 = space / non-letter). This is all the client
// needs to render the board — it never receives the answer phrase itself.
function getPositionNumbers(phrase) {
    const lettermap = generateLettermap(phrase);
    return [...phrase].map(ch => {
        const upper = ch.toUpperCase();
        return /[A-Z]/.test(upper) && lettermap[upper] ? lettermap[upper] : 0;
    });
}

function timeToSeconds(formatted) {
    const [m, s] = formatted.split(':').map(Number);
    return (m || 0) * 60 + (s || 0);
}

function isLevelSolved(session) {
    const required = new Set(session.currentPhrase.replace(/[^a-zA-Z]/g, '').toUpperCase().split(''));
    return [...required].every(letter => session.guessedLetters.includes(letter));
}

// ==================== HELPER FUNCTIONS ====================

// Shuffle-bag sampling: phrases already used in this run (excludePhrases)
// are skipped until the difficulty pool is exhausted, then the bag refills.
function getPhraseForLevel(level, excludePhrases = []) {
    const difficulty = level <= 3 ? 'easy' : level <= 6 ? 'medium' : 'hard';
    const pool = getPhrasesSync().filter(p => p.difficulty === difficulty);
    const fresh = pool.filter(p => !excludePhrases.includes(p.phrase));
    const available = fresh.length > 0 ? fresh : pool;
    return available[Math.floor(Math.random() * available.length)];
}

function getSpacePositions(phrase) {
    const spaces = [];
    for (let i = 0; i < phrase.length; i++) {
        if (phrase[i] === ' ') {
            spaces.push(i);
        }
    }
    return spaces;
}

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

function generateSessionId() {
    return crypto.randomBytes(16).toString('hex');
}

module.exports = {
    generateLettermap,
    getPositionNumbers,
    getPhraseForLevel,
    getSpacePositions,
    formatTime,
    timeToSeconds,
    isLevelSolved,
    generateSessionId
};
