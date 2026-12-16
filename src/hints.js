// Curated hint vocabulary: real programming terms whose built-in
// definitions never contain the answer word. At startup these are
// upgraded with exact-word Datamuse definitions where a clean computing
// sense exists (see loadHintsFromAPI) — the word list itself never
// changes, so hints stay coherent regardless of the network.
const logger = require('./logger');
const { DATAMUSE_BASE_URL } = require('./config');
const { generateLettermap } = require('./gameLogic');

const HINT_WORDS = [
    { word: 'ALGORITHM', explanation: 'A step-by-step procedure for solving a problem' },
    { word: 'BINARY', explanation: 'Base-two number system using only 0 and 1' },
    { word: 'BIT', explanation: 'A single binary digit, either 0 or 1' },
    { word: 'BYTE', explanation: 'A unit of digital information made of eight bits' },
    { word: 'CACHE', explanation: 'A small fast store keeping recently used items close at hand' },
    { word: 'CLOUD', explanation: 'Computing resources accessed over the internet instead of a local machine' },
    { word: 'CODE', explanation: 'Instructions that tell a computer what to do' },
    { word: 'COMPILER', explanation: 'A program that translates source text into machine instructions' },
    { word: 'COMPUTER', explanation: 'An electronic machine that processes information' },
    { word: 'CURSOR', explanation: 'Blinking marker showing where the next character will appear' },
    { word: 'DATA', explanation: 'Facts and figures collected for analysis' },
    { word: 'DATABASE', explanation: 'An organised collection of records kept in one place' },
    { word: 'DEBUG', explanation: 'To find and strip out faults in a program' },
    { word: 'DELETE', explanation: 'To remove something permanently' },
    { word: 'ENCRYPT', explanation: 'To scramble information so only the intended reader can read it' },
    { word: 'ERROR', explanation: 'A mistake that makes a program behave incorrectly' },
    { word: 'FILE', explanation: 'A named collection of data stored on a disk' },
    { word: 'FIREWALL', explanation: 'A barrier that blocks unwanted network traffic' },
    { word: 'FOLDER', explanation: 'A container for organising files on a device' },
    { word: 'FUNCTION', explanation: 'A reusable block that performs a task when it is called' },
    { word: 'HARDWARE', explanation: 'The physical parts of a computer' },
    { word: 'HASH', explanation: 'A fixed-size fingerprint produced from data by a one-way calculation' },
    { word: 'INPUT', explanation: 'Information fed into a program' },
    { word: 'INTERNET', explanation: 'The global network connecting millions of computers' },
    { word: 'JAVA', explanation: 'A popular object-oriented language that runs on many platforms' },
    { word: 'KERNEL', explanation: 'The core part of an operating system that manages resources' },
    { word: 'KEYBOARD', explanation: 'A device with keys for typing characters' },
    { word: 'LANGUAGE', explanation: 'A formal way of writing instructions for a machine' },
    { word: 'LIBRARY', explanation: 'A collection of ready-made code you can reuse' },
    { word: 'LINK', explanation: 'A reference that jumps you to another place or page' },
    { word: 'LOGIN', explanation: 'The act of signing in to an account' },
    { word: 'LOGIC', explanation: 'Reasoning used to make decisions in a program' },
    { word: 'LOOP', explanation: 'A structure that repeats instructions until a condition changes' },
    { word: 'MALWARE', explanation: 'Software designed to harm a system or gain unauthorized access' },
    { word: 'MEMORY', explanation: 'The part of a computer that holds information while it runs' },
    { word: 'MENU', explanation: 'A list of choices shown on screen' },
    { word: 'MONITOR', explanation: 'The screen that displays output' },
    { word: 'NETWORK', explanation: 'Computers connected together to share resources' },
    { word: 'OUTPUT', explanation: 'The result produced by a program' },
    { word: 'PASSWORD', explanation: 'A secret word required to prove your identity when signing in' },
    { word: 'PHISHING', explanation: 'Tricking people into revealing secrets with fake messages' },
    { word: 'PIXEL', explanation: 'The smallest controllable point of light on a screen' },
    { word: 'PRINTER', explanation: 'A device that produces paper copies of pages' },
    { word: 'PROGRAM', explanation: 'A set of instructions that a computer follows' },
    { word: 'PROTOCOL', explanation: 'An agreed set of rules for exchanging data between systems' },
    { word: 'PYTHON', explanation: 'A popular readable language named after a comedy troupe' },
    { word: 'QUERY', explanation: 'A request for information from a database' },
    { word: 'ROUTER', explanation: 'A device that directs traffic between networks' },
    { word: 'RUNTIME', explanation: 'The period when a program is actually running' },
    { word: 'SCRIPT', explanation: 'A short program that automates a task' },
    { word: 'SEARCH', explanation: 'To look through data looking for a match' },
    { word: 'SERVER', explanation: 'A computer that provides services to other computers on a network' },
    { word: 'SOFTWARE', explanation: 'Programs and operating systems as opposed to physical parts' },
    { word: 'STORAGE', explanation: 'Keeping information for later use' },
    { word: 'STRING', explanation: 'A sequence of characters, often shown in quotes' },
    { word: 'SYNTAX', explanation: 'The rules that define valid structure in a language' },
    { word: 'SYSTEM', explanation: 'A set of parts working together as a whole' },
    { word: 'TABLE', explanation: 'Data arranged in rows and columns' },
    { word: 'TERMINAL', explanation: 'A text window for typing commands to the computer' },
    { word: 'TEXT', explanation: 'Written characters read by humans and machines' },
    { word: 'THREAD', explanation: 'A single sequence of execution inside a process' },
    { word: 'TOKEN', explanation: 'A small verifiable piece of data proving identity' },
    { word: 'UPLOAD', explanation: 'To send data from your device to a remote server' },
    { word: 'USER', explanation: 'A person who operates a computer system' },
    { word: 'VERIFY', explanation: 'To check that something is correct and genuine' },
    { word: 'VIRUS', explanation: 'Malicious code that copies itself and spreads' },
    { word: 'WEB', explanation: 'The system of linked pages accessed through a browser' },
    { word: 'WIFI', explanation: 'Wireless networking using radio waves' },
    { word: 'WIRELESS', explanation: 'Networked without cables' },
    { word: 'WORM', explanation: 'Self-copying malware that spreads across networks without a host program' },
];

// Definitions are upgraded from the Datamuse API at startup: exact-word
// lookups ("sp=") for the curated terms above, keeping only senses that
// read as computing definitions and don't give the word away. Terms whose
// API senses don't pass keep their built-in definition, so hints are
// coherent with or without the network.
let hintCache = [...HINT_WORDS];
let hintsLoaded = false;
let loadingHints = false;

const PROGRAMMING_KEYWORDS = [
    'computer', 'program', 'software', 'data', 'code', 'language',
    'machine', 'system', 'network', 'file', 'digital', 'information', 'electronic',
];

async function fetchDefinition(word) {
    const url = `${DATAMUSE_BASE_URL}/words?sp=${encodeURIComponent(word.toLowerCase())}&md=d&max=5`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Datamuse HTTP ${res.status}`);
    const results = await res.json();
    const entry = results.find(r => r.word && r.word.toLowerCase() === word.toLowerCase());
    if (!entry?.defs) return null;
    const wholeWord = new RegExp(`\\b${word}\\b`, 'i');
    for (const raw of entry.defs) {
        const def = raw.split('\t').pop().trim().replace(/\s+/g, ' ');
        if (def.length < 15 || def.length > 160) continue;
        if (wholeWord.test(def)) continue;
        if (!PROGRAMMING_KEYWORDS.some(k => def.toLowerCase().includes(k))) continue;
        return def;
    }
    return null;
}

// Expansion pool: topic seeds plus every curated term as its own seed.
// Candidates must be plain alphabetic words with a reasonably common
// frequency and a definition that clearly reads as computing — that
// filter is what keeps the ~500-word pool coherent instead of random.
const EXPANSION_SEEDS = [
    'programming', 'software', 'computer science', 'data', 'internet', 'algorithm',
    'database', 'network', 'security', 'operating system', 'web development',
    'mobile app', 'artificial intelligence', 'machine learning', 'data structure',
    'file system', 'cryptography', 'compiler', 'debugger', 'user interface',
    'computer graphics', 'video game', 'encoding', 'protocol', 'hardware', 'firmware',
    'emulator', 'computer vision', 'big data', 'blockchain', 'automation',
    'electronics', 'signal', 'circuit', 'device', 'user experience', 'testing',
    'deployment', 'version control', 'code review', 'open source', 'privacy',
    'authentication', 'authorization', 'compression', 'serialization', 'parsing',
    'compilation', 'virtualization', 'containers', 'microservices', 'serverless',
    'monitoring', 'logging', 'profiling', 'optimization', 'scalability',
    'reliability', 'backend', 'frontend', 'full stack programming', 'embedded systems',
    'sensor', 'simulation', 'modeling', 'visualization', 'animation', 'rendering',
    'audio', 'video streaming', 'search engine', 'recommendation system',
    'web browser', 'email', 'social media', 'data analysis', 'statistics',
    'mathematics', 'engineering', 'science', 'technology', 'research',
    'computer networks', 'embedded systems', 'signal processing', 'image processing',
    'speech recognition', 'text mining', 'information retrieval', 'human computer interaction',
    'software engineering', 'systems theory', 'information theory', 'coding theory',
];

const TARGET_HINT_COUNT = 500;
const STRONG_COMPUTING = /\(computing\)|\(programming\)|computer program|programming language|in computing|computer science|software|operating system|source code|data structure/i;

function pickComputingDefinition(word, defs) {
    const wholeWord = new RegExp(`\\b${word}\\b`, 'i');
    for (const raw of defs || []) {
        const def = raw.split('\t').pop().trim().replace(/\s+/g, ' ');
        if (def.length < 15 || def.length > 160) continue;
        if (wholeWord.test(def)) continue;
        if (def.startsWith('(') && !/^\(computing|^\(programming|^\(technology|^\(internet/i.test(def)) continue;
        const hits = PROGRAMMING_KEYWORDS.filter(k => def.toLowerCase().includes(k)).length;
        if (STRONG_COMPUTING.test(def) || hits >= 2) return def;
    }
    return null;
}

async function fetchExpansionPool(curatedLowercase, onBatch) {
    const pool = new Map();
    const seeds = [...new Set([...EXPANSION_SEEDS, ...HINT_WORDS.map(h => h.word.toLowerCase())])];
    for (let i = 0; i < seeds.length && pool.size < TARGET_HINT_COUNT; i += 8) {
        const sizeBefore = pool.size;
        const batch = seeds.slice(i, i + 8);
        const results = await Promise.allSettled(batch.map(seed => {
            const url = `${DATAMUSE_BASE_URL}/words?ml=${encodeURIComponent(seed)}&topics=programming,computer,science&md=df&max=100`;
            return fetch(url, { signal: AbortSignal.timeout(8000) }).then(r => {
                if (!r.ok) throw new Error(`Datamuse HTTP ${r.status}`);
                return r.json();
            });
        }));
        for (const r of results) {
            if (r.status !== 'fulfilled') continue;
            for (const entry of r.value) {
                const word = (entry.word || '').toLowerCase();
                if (!/^[a-z]{3,10}$/.test(word) || curatedLowercase.has(word) || pool.has(word)) continue;
                const freqTag = (entry.tags || []).find(t => t.startsWith('f:'));
                if (!freqTag || parseFloat(freqTag.slice(2)) < 1) continue;
                const definition = pickComputingDefinition(word, entry.defs);
                if (!definition) continue;
                pool.set(word, { word: word.toUpperCase(), explanation: definition });
            }
        }
        // Publish each batch immediately so early games benefit while
        // later batches are still loading.
        if (onBatch && pool.size > sizeBefore) {
            onBatch([...pool.values()].slice(sizeBefore));
        }
    }
    return [...pool.values()];
}

async function loadHintsFromAPI() {
    if (loadingHints || hintsLoaded) return hintCache;
    loadingHints = true;
    try {
        const resolved = [];
        for (let i = 0; i < HINT_WORDS.length; i += 12) {
            const batch = HINT_WORDS.slice(i, i + 12);
            const defs = await Promise.all(batch.map(h => fetchDefinition(h.word).catch(() => null)));
            batch.forEach((hint, idx) => {
                resolved.push({ word: hint.word, explanation: defs[idx] || hint.explanation });
            });
        }

        // Publish curated definitions immediately, then merge expansion
        // batches as they arrive (games started early still get some
        // expanded hints; the pool is complete once loading finishes).
        hintCache = resolved;
        const curatedLowercase = new Set(HINT_WORDS.map(h => h.word.toLowerCase()));
        const knownWords = new Set(hintCache.map(h => h.word.toLowerCase()));
        const expanded = await fetchExpansionPool(curatedLowercase, batch => {
            for (const entry of batch) {
                const key = entry.word.toLowerCase();
                if (!knownWords.has(key) && hintCache.length < TARGET_HINT_COUNT) {
                    hintCache.push(entry);
                    knownWords.add(key);
                }
            }
        });
        // Random subset when overshot: the pool varies between restarts,
        // and getHintsForPhrase already shuffles per game.
        for (let i = expanded.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [expanded[i], expanded[j]] = [expanded[j], expanded[i]];
        }
        hintCache = [...resolved, ...expanded].slice(0, TARGET_HINT_COUNT);
        logger.info(`✅ Hints ready: ${hintCache.length} words (curated vocabulary with Datamuse definitions + expanded pool)`);
    } catch (error) {
        logger.error('❌ Hint load failed, keeping built-in definitions:', error);
    } finally {
        hintsLoaded = true;
        loadingHints = false;
    }
    return hintCache;
}

// Randomized greedy set-cover: shuffle the eligible pool, then repeatedly
// take the word covering the most still-uncovered phrase letters (ties
// broken by shuffle order), fill any remaining slots at random. The
// supplied hints therefore collectively contain every distinct letter of
// the phrase whenever the vocabulary makes that possible within `count`.
function selectHintsForPhrase(pool, phrase, count = 10) {
    const phraseLetters = new Set(phrase.toLowerCase().replace(/[^a-z]/g, '').split(''));
    const eligible = pool.filter(hint =>
        [...hint.word].every(ch => phraseLetters.has(ch.toLowerCase()))
    );

    const shuffled = [...eligible];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const uncovered = new Set(phraseLetters);
    const chosen = [];
    const used = new Set();
    while (chosen.length < count && uncovered.size > 0) {
        let best = null;
        let bestGain = 0;
        for (const hint of shuffled) {
            if (used.has(hint)) continue;
            const gain = [...new Set(hint.word.toLowerCase())].filter(ch => uncovered.has(ch)).length;
            if (gain > bestGain) {
                best = hint;
                bestGain = gain;
                if (gain === uncovered.size) break;
            }
        }
        if (!best || bestGain === 0) break;
        chosen.push(best);
        used.add(best);
        for (const ch of best.word.toLowerCase()) uncovered.delete(ch);
    }

    // Swap improvement: if letters remain uncovered, try replacing a
    // chosen word with an unchosen one that covers a missing letter
    // without losing net coverage. Keeps the count fixed.
    const coveredBy = list => new Set(list.flatMap(h => [...h.word.toLowerCase()]));
    let guard = 0;
    while (uncovered.size > 0 && chosen.length > 0 && guard++ < 50) {
        let improved = false;
        outer:
        for (const letter of uncovered) {
            for (const cand of shuffled) {
                if (used.has(cand) || !cand.word.toLowerCase().includes(letter)) continue;
                for (let idx = 0; idx < chosen.length; idx++) {
                    const trial = [...chosen];
                    trial[idx] = cand;
                    const missing = [...phraseLetters].filter(ch => !coveredBy(trial).has(ch)).length;
                    if (missing < uncovered.size) {
                        used.delete(chosen[idx]);
                        chosen[idx] = cand;
                        used.add(cand);
                        uncovered.clear();
                        for (const ch of phraseLetters) if (!coveredBy(chosen).has(ch)) uncovered.add(ch);
                        improved = true;
                        break outer;
                    }
                }
            }
        }
        if (!improved) break;
    }

    for (const hint of shuffled) {
        if (chosen.length >= count) break;
        if (!used.has(hint)) {
            chosen.push(hint);
            used.add(hint);
        }
    }

    // Always supply `count` hints: if fewer than that many words fit the
    // phrase's letters, fill the remaining slots with the closest words
    // (fewest letters outside the phrase, shuffled for ties). Their
    // out-of-phrase letters render as gaps on the client.
    if (chosen.length < count) {
        const outsideCount = hint =>
            [...hint.word.toLowerCase()].filter(ch => !phraseLetters.has(ch)).length;
        const rest = pool.filter(hint => !used.has(hint));
        for (let i = rest.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        rest.sort((a, b) => outsideCount(a) - outsideCount(b));
        for (const hint of rest) {
            if (chosen.length >= count) break;
            chosen.push(hint);
            used.add(hint);
        }
    }
    return chosen;
}

function getHintsForPhrase(phrase, count = 10) {
    return selectHintsForPhrase(hintCache, phrase, count);
}

// Hints are sent without the hint word itself (only its length and the tile
// number for each letter), so the answer can't be read out of the payload.
function formatHintsForClient(phrase, hints) {
    const lettermap = generateLettermap(phrase);
    return hints.map(hint => ({
        explanation: hint.explanation,
        wordLength: hint.word.length,
        letterNumbers: [...hint.word].map(ch => lettermap[ch.toUpperCase()] || 0)
    }));
}

module.exports = {
    HINT_WORDS,
    loadHintsFromAPI,
    selectHintsForPhrase,
    getHintsForPhrase,
    formatHintsForClient,
    getHintStatus: () => ({ hintsLoaded, hintCount: hintCache.length }),
};
