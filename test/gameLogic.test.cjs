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

test('parseWikipediaExtract builds a cleaned phrase+explanation entry', () => {
    const { parseWikipediaExtract } = require('../src/phraseSource');
    const extract =
        'An algorithm is a finite sequence of instructions for solving a problem. ' +
        'Algorithms are used for calculation and data processing in computer science.';
    const entry = parseWikipediaExtract(extract, 'easy');
    assert.ok(entry);
    assert.equal(entry.source, 'Wikipedia');
    assert.equal(entry.difficulty, 'easy');
    assert.match(entry.phrase, /^An algorithm is a finite sequence/);
    assert.match(entry.explanation, /^Algorithms are used/);
});

test('parseWikipediaExtract strips parentheticals and rejects unusable extracts', () => {
    const { parseWikipediaExtract } = require('../src/phraseSource');
    const withParens =
        'In computing, a compiler (from compile) translates code into machine language. ' +
        'Compilers are essential tools for running programs written in high-level languages.';
    const entry = parseWikipediaExtract(withParens, 'medium');
    assert.ok(entry);
    assert.equal(entry.phrase.includes('('), false);

    assert.equal(parseWikipediaExtract('Short. Tiny.', 'easy'), null);
    assert.equal(parseWikipediaExtract('Mercury may refer to several things in computing and astronomy topics here today. It is described in many articles across the web.', 'easy'), null);
    assert.equal(parseWikipediaExtract('', 'easy'), null);
});

test('curated hint words are coherent: definitions never contain the word', () => {
    const { HINT_WORDS, getHintsForPhrase } = require('../src/hints');
    assert.ok(HINT_WORDS.length >= 40);
    for (const hint of HINT_WORDS) {
        assert.equal(new RegExp(`\\b${hint.word}\\b`, 'i').test(hint.explanation), false,
            `${hint.word} definition gives away its own word: ${hint.explanation}`);
    }
    const hints = getHintsForPhrase('A byte consists of eight bits', 10);
    assert.equal(hints.length, 10); // always exactly 10 when the pool allows
    // Coverage-selected hints come first and use only phrase letters;
    // any later fillers are closest-miss words (may exceed phrase letters).
    const firstFiller = hints.findIndex(hint =>
        ![...hint.word].every(ch => 'a byte consists of eight bits'.includes(ch.toLowerCase())));
    const eligible = firstFiller === -1 ? hints : hints.slice(0, firstFiller);
    assert.ok(eligible.length > 0, 'expected at least one fully in-phrase hint');
});

test('selectHintsForPhrase covers every distinct phrase letter when possible', () => {
    const { selectHintsForPhrase } = require('../src/hints');
    const pool = [
        { word: 'BEAD', explanation: 'x' },
        { word: 'CAFE', explanation: 'x' },
        { word: 'DEAF', explanation: 'x' },
        { word: 'CHEF', explanation: 'x' },
        { word: 'HIGH', explanation: 'x' },
        { word: 'JIG', explanation: 'x' },
        { word: 'JAZZ', explanation: 'x' }, // contains Z, not in phrase -> ineligible
    ];
    for (let trial = 0; trial < 20; trial++) {
        const selected = selectHintsForPhrase(pool, 'abcdefghij', 5);
        assert.equal(selected.length, 5);
        const covered = new Set(selected.flatMap(h => [...h.word.toLowerCase()]));
        assert.deepEqual([...covered].sort(), [...'abcdefghij'].sort(),
            `trial ${trial}: hints ${selected.map(h => h.word)} miss some phrase letter`);
        assert.equal(selected.some(h => h.word === 'JAZZ'), false);
    }
});

test('selectHintsForPhrase always returns count hints when the pool allows', () => {
    const { selectHintsForPhrase } = require('../src/hints');
    const pool = [
        { word: 'AB', explanation: 'x' },
        { word: 'BC', explanation: 'x' },
        { word: 'AX', explanation: 'x' }, // 1 letter outside phrase "abc..."
        { word: 'XYZ', explanation: 'x' }, // 3 letters outside
        { word: 'AQ', explanation: 'x' }, // 1 letter outside
        { word: 'ZZZ', explanation: 'x' },
    ];
    const selected = selectHintsForPhrase(pool, 'abc', 5);
    assert.equal(selected.length, 5);
    // Eligible words come first; fillers prefer fewer outside letters.
    assert.deepEqual(selected.slice(0, 2).map(h => h.word).sort(), ['AB', 'BC']);
    assert.equal(selected[2].word === 'XYZ' || selected[2].word === 'ZZZ', false);
});

test('selectHintsForPhrase degrades gracefully when coverage is impossible', () => {
    const { selectHintsForPhrase } = require('../src/hints');
    const pool = [{ word: 'AB', explanation: 'x' }, { word: 'BC', explanation: 'x' }];
    const selected = selectHintsForPhrase(pool, 'abcd', 10);
    assert.equal(selected.length, 2); // best effort: returns what exists, no crash/hang
});

test('external API endpoints default to public URLs and are env-configurable', () => {
    const { DATAMUSE_BASE_URL, WIKIPEDIA_API_URL } = require('../src/config');
    assert.ok(DATAMUSE_BASE_URL.startsWith('https://'), DATAMUSE_BASE_URL);
    assert.ok(WIKIPEDIA_API_URL.startsWith('https://'), WIKIPEDIA_API_URL);
    assert.equal(DATAMUSE_BASE_URL.endsWith('/'), false);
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
