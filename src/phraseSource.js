// Phrase sourcing from Wikipedia (CC BY-SA 4.0 — attribution shown on the
// reveal screens and in the README). A curated seed list of article titles
// is fetched in batches; the first intro sentence becomes the puzzle
// phrase and the second its explanation. Anything unusable is filtered
// out, and the hand-written phrases in phrases.js remain the fallback.
const logger = require('./logger');
const { WIKIPEDIA_API_URL } = require('./config');
const { GAME_PHRASES } = require('./phrases');

const SEED_TERMS = {
    easy: [
        'Algorithm', 'Binary code', 'Bit', 'Byte', 'Compiler', 'Computer programming',
        'Data', 'Database', 'Debugging', 'Internet', 'World Wide Web',
        'Python (programming language)', 'JavaScript', 'Java (programming language)',
        'C (programming language)', 'HTML', 'CSS', 'SQL', 'Linux', 'Open source',
        'Operating system', 'Random-access memory', 'URL', 'HTTP',
        'Transmission Control Protocol', 'IP address', 'Email', 'Web browser',
        'Computer keyboard', 'Central processing unit', 'Software', 'Hardware',
        'File format', 'Source code', 'Programming language', 'Variable (computer science)',
        'Loop (programming)', 'Condition (computer science)', 'Function (information technology)',
        'Screenshot',
    ],
    medium: [
        'Binary search algorithm', 'Sorting algorithm', 'Recursion (computer science)',
        'Object-oriented programming', 'Inheritance (object-oriented programming)',
        'Polymorphism (computer science)', 'Encapsulation (computer science)',
        'Data structure', 'Linked list', 'Stack (abstract data type)',
        'Queue (abstract data type)', 'Tree (data structure)', 'Hash table',
        'Graph traversal', 'Dynamic programming', 'Greedy algorithm', 'Big O notation',
        'REST', 'API', 'JSON', 'XML', 'Git', 'Version control',
        'Command-line interface', 'Shell (computing)', 'Scripting language',
        'Interpreter (computing)', 'Library (computing)', 'Software framework',
        'Software development process', 'Agile software development',
        'Test-driven development', 'Unit testing', 'Continuous integration', 'DevOps',
        'Cybersecurity', 'Encryption', 'Authentication', 'Firewall (computing)',
        'Malware', 'Computer virus', 'Phishing',
    ],
    hard: [
        'Turing machine', 'NP-completeness', 'P versus NP problem', 'Quantum computing',
        'Neural network', 'Machine learning', 'Artificial intelligence', 'Big data',
        'Cloud computing', 'Distributed computing', 'Parallel computing',
        'Concurrency (computer science)', 'Deadlock', 'Race condition',
        'Mutual exclusion', 'Semaphore (programming)', 'Garbage collection (computer science)',
        'Memory management', 'Virtual memory', 'Cache (computing)',
        'Compiler construction', 'Lexical analysis', 'Parsing', 'Formal grammar',
        'Regular expression', 'Finite-state machine', 'Context-free grammar',
        'Lambda calculus', 'Functional programming', 'Declarative programming',
        'Imperative programming', 'Assembly language', 'Machine code', 'Bytecode',
        'Just-in-time compilation', 'Linker (computing)', 'Kernel (operating system)',
        'System call', 'Device driver', 'Firmware', 'Unified Extensible Firmware Interface',
    ],
};

function cleanSentence(s) {
    return s
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/\s+([.,;:!?])/g, '$1')
        .trim();
}

function splitSentences(text) {
    const withoutParens = String(text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ');
    return (withoutParens.match(/[^.!?]+[.!?]+/g) || []).map(cleanSentence).filter(Boolean);
}

function isUsableSentence(s, minLen, maxLen) {
    if (!s || s.length < minLen || s.length > maxLen) return false;
    // Letters, spaces, and light punctuation only — drops dates, symbols, markup residue.
    return /^[A-Za-z ,.'-]+$/.test(s);
}

function parseWikipediaExtract(extract, difficulty) {
    if (!extract) return null;
    const sentences = splitSentences(extract);
    // Try the first few consecutive sentence pairs; leads vary in shape.
    for (let i = 0; i + 1 < sentences.length && i < 3; i++) {
        const phrase = sentences[i];
        const explanation = sentences[i + 1];
        if (!isUsableSentence(phrase, 25, 140) || !isUsableSentence(explanation, 20, 400)) continue;
        if (/may refer to|can refer to|disambiguation/i.test(phrase)) continue;
        return { phrase, explanation, difficulty, source: 'Wikipedia' };
    }
    return null;
}

async function fetchBatch(titles, difficulty) {
    const url = new URL(WIKIPEDIA_API_URL);
    url.search = new URLSearchParams({
        action: 'query',
        prop: 'extracts',
        exintro: '1',
        explaintext: '1',
        exsentences: '3',
        exlimit: 'max',
        titles: titles.join('|'),
        redirects: '1',
        format: 'json',
        formatversion: '2',
    }).toString();

    const res = await fetch(url, {
        headers: { 'User-Agent': 'FiggeritsGame/1.0 (https://github.com/Firenadoed/Programming-FiggerIts-Copy)' },
        signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
    const data = await res.json();
    const pages = data?.query?.pages || [];
    return pages
        .map(page => parseWikipediaExtract(page.extract, difficulty))
        .filter(Boolean);
}

let cachedPhrases = null;

async function loadPhrases() {
    if (cachedPhrases) return cachedPhrases;
    const fetched = [];
    for (const [difficulty, terms] of Object.entries(SEED_TERMS)) {
        const batches = [];
        for (let i = 0; i < terms.length; i += 20) {
            batches.push(terms.slice(i, i + 20));
        }
        const results = await Promise.allSettled(batches.map(b => fetchBatch(b, difficulty)));
        for (const r of results) {
            if (r.status === 'fulfilled') fetched.push(...r.value);
            else logger.warn('Wikipedia batch failed:', r.reason?.message || r.reason);
        }
    }

    const seen = new Set(GAME_PHRASES.map(p => p.phrase.toLowerCase()));
    const fresh = fetched.filter(p => !seen.has(p.phrase.toLowerCase()));
    cachedPhrases = [...GAME_PHRASES, ...fresh];
    logger.info(`📚 Phrases ready: ${cachedPhrases.length} (${fresh.length} from Wikipedia, ${GAME_PHRASES.length} built-in)`);
    return cachedPhrases;
}

function getPhrasesSync() {
    return cachedPhrases || GAME_PHRASES;
}

module.exports = { SEED_TERMS, cleanSentence, splitSentences, parseWikipediaExtract, loadPhrases, getPhrasesSync };
