const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
    generateLettermap,
    getPositionNumbers,
    getPhraseForLevel,
    getSpacePositions,
    formatTime,
    timeToSeconds,
    isLevelSolved,
} = require('../src/gameLogic');
const { formatHintsForClient } = require('../src/hints');

test('generateLettermap numbers distinct letters in first-appearance order', () => {
    assert.deepEqual(generateLettermap('ABCA'), { A: 1, B: 2, C: 3 });
    assert.deepEqual(generateLettermap('a b A'), { A: 1, B: 2 });
});

test('getPositionNumbers maps spaces to 0 and letters to tile numbers', () => {
    assert.deepEqual(getPositionNumbers('AB A'), [1, 2, 0, 1]);
    assert.deepEqual(getPositionNumbers('aA'), [1, 1]);
});

test('getSpacePositions returns space indexes', () => {
    assert.deepEqual(getSpacePositions('a b  c'), [1, 3, 4]);
    assert.deepEqual(getSpacePositions('abc'), []);
});

test('formatTime / timeToSeconds round-trip', () => {
    assert.equal(formatTime(0), '00:00');
    assert.equal(formatTime(65), '01:05');
    assert.equal(formatTime(600), '10:00');
    assert.equal(timeToSeconds('01:05'), 65);
    assert.equal(timeToSeconds(formatTime(187)), 187);
});

test('isLevelSolved requires every distinct phrase letter to be guessed', () => {
    const session = { currentPhrase: 'ABCA!', guessedLetters: ['A', 'B'] };
    assert.equal(isLevelSolved(session), false);
    session.guessedLetters.push('C');
    assert.equal(isLevelSolved(session), true);
    // Wrong guesses present do not affect the result.
    session.guessedLetters.push('Z');
    assert.equal(isLevelSolved(session), true);
});

test('getPhraseForLevel picks phrases from the level difficulty band', () => {
    for (let i = 0; i < 25; i++) {
        assert.equal(getPhraseForLevel(1).difficulty, 'easy');
        assert.equal(getPhraseForLevel(3).difficulty, 'easy');
        assert.equal(getPhraseForLevel(4).difficulty, 'medium');
        assert.equal(getPhraseForLevel(6).difficulty, 'medium');
        assert.equal(getPhraseForLevel(7).difficulty, 'hard');
        assert.equal(getPhraseForLevel(10).difficulty, 'hard');
    }
});

test('getPhraseForLevel shuffle-bag skips already-used phrases', () => {
    const first = getPhraseForLevel(1);
    for (let i = 0; i < 50; i++) {
        assert.notEqual(getPhraseForLevel(1, [first.phrase]).phrase, first.phrase);
    }
    // Pool exhausted -> bag refills from the full pool instead of failing.
    const { GAME_PHRASES } = require('../src/phrases');
    const allEasy = GAME_PHRASES.filter(p => p.difficulty === 'easy').map(p => p.phrase);
    const refilled = getPhraseForLevel(1, allEasy);
    assert.ok(allEasy.includes(refilled.phrase));
});

test('formatHintsForClient never includes the hint word', () => {
    const phrase = 'CODE';
    const hints = [{ word: 'CODE', explanation: 'Instructions for a computer' }];
    const [hint] = formatHintsForClient(phrase, hints);
    assert.equal('word' in hint, false);
    assert.equal(hint.wordLength, 4);
    assert.deepEqual(hint.letterNumbers, [1, 2, 3, 4]);
    assert.equal(hint.explanation, 'Instructions for a computer');
});
