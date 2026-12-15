const logger = require('./logger');
const { generateLettermap } = require('./gameLogic');

// Fallback hints are seeded immediately so games started before the
// Datamuse preload finishes still have hints; the API result replaces
// this list once loaded.
const FALLBACK_HINTS = [
    { word: "CODE", explanation: "Instructions for a computer" },
    { word: "DATA", explanation: "Information stored in a computer" },
    { word: "PROGRAM", explanation: "A set of instructions" },
    { word: "ALGORITHM", explanation: "Step by step procedure" },
    { word: "NETWORK", explanation: "Connected computers" },
    { word: "DATABASE", explanation: "Organized data storage" },
    { word: "SOFTWARE", explanation: "Programs and data" },
    { word: "HARDWARE", explanation: "Physical computer parts" },
    { word: "COMPILER", explanation: "Translates code" },
    { word: "DEBUG", explanation: "Remove errors" },
    { word: "BINARY", explanation: "Base-2 number system" },
    { word: "CLOUD", explanation: "Internet-based computing" }
];

let hintCache = [...FALLBACK_HINTS];
let hintsLoaded = false;
let loadingHints = false;

async function loadHintsFromAPI() {
    if (loadingHints) return;
    if (hintsLoaded && hintCache.length > 0) return;
    
    loadingHints = true;
    logger.info('🔄 Loading hints from Datamuse API...');
    
    try {
        const words = ["software", "hardware", "algorithm", "data", "network", "database", "programming", "debugging", "compiler", "encryption"];
        const fetchPromises = words.map(word =>
            fetch(`https://api.datamuse.com/words?ml=${word}&md=d&max=500`, { signal: AbortSignal.timeout(8000) })
                .then(res => {
                    if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
                    return res.json();
                })
                .catch(() => [])
        );

        const results = await Promise.all(fetchPromises);
        const apiHints = [];

        results.forEach(definitions => {
            definitions.forEach(definition => {
                if (definition.defs && definition.defs.length > 0) {
                    const programmingDefs = definition.defs.filter(def =>
                        ['software', 'programmer', 'computer programming', 'programming', 'computer', 'web development', 'virus']
                        .some(keyword => def.toLowerCase().includes(keyword)) &&
                        !def.includes(definition.word) &&
                        !/Acronym|acronym|Abbreviation|Initialism|misspell|radio|misspelling|Alternative spelling|short for|Alternative|abbr/gi.test(def)
                    );
                    if (programmingDefs.length > 0 && definition.word.length < 10) {
                        apiHints.push({
                            word: definition.word.toUpperCase(),
                            explanation: programmingDefs[0].replace(/\b(adj|n|adv|v)\b/gi, '').trim()
                        });
                    }
                }
            });
        });
        
        if (apiHints.length > 0) {
            hintCache = apiHints;
        } else {
            logger.warn('⚠️ No hints from API, keeping fallback hints');
        }

        for (let i = hintCache.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [hintCache[i], hintCache[j]] = [hintCache[j], hintCache[i]];
        }

        hintsLoaded = true;
        loadingHints = false;
        logger.info('✅ Hints ready:', hintCache.length);

        return hintCache;
    } catch (error) {
        logger.error('❌ Failed to load hints:', error);
        loadingHints = false;
        useFallbackHints();
        return hintCache;
    }
}

function useFallbackHints() {
    hintCache = [...FALLBACK_HINTS];
    hintsLoaded = true;
    logger.info('📋 Fallback hints ready:', hintCache.length);
}

function getHintsForPhrase(phrase, count = 10) {
    const availableHints = hintCache.filter(hint => {
        const word = hint.word;
        for (let i = 0; i < word.length; i++) {
            if (!phrase.toLowerCase().includes(word[i].toLowerCase())) {
                return false;
            }
        }
        return true;
    });
    
    const shuffled = [...availableHints];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    
    return shuffled.slice(0, count);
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

module.exports = { loadHintsFromAPI, getHintsForPhrase, formatHintsForClient, getHintStatus: () => ({ hintsLoaded, hintCount: hintCache.length }) };
