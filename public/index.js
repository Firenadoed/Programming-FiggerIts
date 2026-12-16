// ==================== CONFIGURATION ====================

let gameSessionId = null;
let currentLevel = 1;
let currentHearts = 5;
let timerInterval = null;
let formattedTime = '00:00';
let seconds = 0;
let minutes = 0;
let isMultiplayer = false;
let multiplayerGameId = null;
let opponentName = null;

// ==================== DOM REFERENCES ====================

const registerform = document.getElementById('registerform');
const loginform = document.getElementById('loginform');
const fullcontainer = document.querySelector('.fullcontainer');
const container = document.querySelector('.container');
const factcont = document.querySelector('.factcontainer');
const hintcont = document.querySelector('.hintcontainer');
const bodydiags = document.getElementById('bodydiags');
const headtext = document.getElementById('leveltext');
const unclickable2 = document.querySelector('.unclickable2');
const mainmenu = document.querySelector('.mainmenu');
const endbox = document.querySelector('.gameend');
const leaderboardcont = document.querySelector('.leaderboardcont');
const gameover = document.getElementById('gameover');
const muteToggle = document.getElementById('muteToggle');
const bgmusic = document.getElementById('bgmusic');

// ==================== HINT SYSTEM ====================

var positionNumbers = []; // per-position tile numbers from the server; the phrase itself is never sent to the client
var currentHints = [];
var pendingGuessInput = null; // multiplayer input awaiting a guess_result

// Announce game events to screen readers via the aria-live status region.
function announce(message) {
    const el = document.getElementById('gameStatus');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = message; }, 50);
}

// Server-authoritative guessing: the server checks the letter and owns hearts/score.
async function submitGuess(letter, tileNumber) {
    if (isMultiplayer) {
        if (socket) socket.emit('multiplayer_guess', { gameId: multiplayerGameId, letter, tileNumber: Number(tileNumber) });
        return null; // resolved asynchronously by the guess_result handler
    }
    try {
        // Auth rides in the httpOnly cookie set by /login (sent automatically same-origin).
        // tileNumber tells the server which tile this letter is claimed for.
        const response = await fetch('/api/game/guess', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: gameSessionId, letter, tileNumber: Number(tileNumber) })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Guess failed');
        return data;
    } catch (error) {
        console.error('Guess error:', error);
        return null;
    }
}

function focusNextInput(fromInput, selector, scopeEl) {
    const allInputs = [...(scopeEl || document).querySelectorAll(selector)];
    const startIndex = allInputs.indexOf(fromInput);
    if (startIndex === -1) return;
    // Skip filled/disabled tiles (e.g. same-letter tiles solved via a hint)
    // and wrap around, so focus always lands on the next playable box.
    for (let step = 1; step < allInputs.length; step++) {
        const next = allInputs[(startIndex + step) % allInputs.length];
        if (next && !next.disabled && !next.value) {
            next.focus();
            return;
        }
    }
}

// Manual arrow-key navigation between tiles (skips disabled/filled tiles).
function focusAdjacentInput(fromInput, selector, direction, scopeEl) {
    const allInputs = [...(scopeEl || document).querySelectorAll(selector)];
    const startIndex = allInputs.indexOf(fromInput);
    if (startIndex === -1) return;
    for (let step = 1; step < allInputs.length; step++) {
        const next = allInputs[(startIndex + direction * step + allInputs.length) % allInputs.length];
        if (next && !next.disabled) {
            next.focus();
            return;
        }
    }
}

function focusFirstMenuButton() {
    document.querySelector('.buttoncase .buttons')?.focus({ preventScroll: true });
}

// ==================== FILL FUNCTIONS ====================

const TILE_INPUT_SELECTOR = '.main-input, .hint-input';

// Tile visual states are token-driven CSS classes (.is-correct /
// .is-highlighted / .is-wrong in style.css) — no inline styles here.
function eachTileInput(fn) {
    document.querySelectorAll(TILE_INPUT_SELECTOR).forEach(fn);
}

function fillAllBoxesWithNumber(number, letter) {
    eachTileInput(input => {
        // No !disabled check: the just-typed box is temporarily disabled
        // while awaiting the server, and it must turn green too. Boxes are
        // only filled after the server confirms this letter+tile, so
        // filling already-disabled (solved) boxes with the same letter is safe.
        if (input.dataset.number === number) {
            input.value = letter;
            input.classList.add('is-correct');
            input.disabled = true;
        }
    });

    checkPhraseCompleteFromHints();
}

function clearAllBoxesWithNumber(number) {
    eachTileInput(input => {
        if (input.dataset.number === number) {
            input.value = '';
            input.disabled = false;
            input.classList.remove('is-correct', 'is-highlighted', 'is-wrong');
        }
    });
}

// ==================== HIGHLIGHT FUNCTIONS ====================

function highlightMatchingBoxes(number) {
    eachTileInput(input => {
        if (input.dataset.number === number) {
            input.classList.add('is-highlighted');
        }
    });
}

function clearHighlights() {
    // Removing .is-highlighted restores idle tiles to token defaults and
    // keeps solved tiles green via their persistent .is-correct class.
    eachTileInput(input => input.classList.remove('is-highlighted', 'is-selected'));
}

// ==================== CREATE MAIN PHRASE BOXES ====================

function createBoxes() {
    let letterindex = 0;
    const containerofinputs = document.createElement('div');
    containerofinputs.classList.add('containerofinputs');

    containerofinputs.addEventListener('click', function(e) {
        if (e.target === this) clearHighlights();
    });

    let wordDiv = null;
    for (let i = 0; i < positionNumbers.length; i++) {
        if (!positionNumbers[i]) {
            wordDiv = null; // next tile starts a new word group (wrap only between words)
            const spaceDiv = document.createElement('div');
            spaceDiv.className = 'tile-space';
            const spaceInput = document.createElement('input');
            spaceInput.type = "text";
            spaceInput.maxLength = 1;
            spaceInput.disabled = true;
            spaceInput.value = ' ';
            spaceInput.className = 'tile-space-input';
            spaceDiv.appendChild(spaceInput);
            containerofinputs.appendChild(spaceDiv);
        } else {
            if (!wordDiv) {
                wordDiv = document.createElement('div');
                wordDiv.className = 'puzzle-word';
                containerofinputs.appendChild(wordDiv);
            }
            const tileNumber = positionNumbers[i];

            const inputcont = document.createElement('div');
            inputcont.className = 'tile-input-wrap';

            const input = document.createElement('input');
            input.type = "text";
            input.maxLength = 1;
            input.id = 'letter' + letterindex;
            input.dataset.position = i;
            input.dataset.number = tileNumber;
            input.setAttribute('aria-label', `Position ${i + 1}, tile ${tileNumber}`);
            input.className = 'main-input';
            input.autocomplete = "off";
            
            input.addEventListener('click', function(e) {
                const number = this.dataset.number;
                clearHighlights();
                highlightMatchingBoxes(number);
                this.classList.add('is-selected');
                e.stopPropagation();
            });
            
            input.addEventListener('input', async function() {
                const input = this;
                const value = input.value.toUpperCase();
                const number = input.dataset.number;
                if (!value) return;
                if (!/^[A-Z]$/.test(value)) {
                    input.value = '';
                    return;
                }
                input.disabled = true; // prevent duplicate submissions while awaiting the server

                if (isMultiplayer) {
                    pendingGuessInput = input;
                    socket.emit('multiplayer_guess', { gameId: multiplayerGameId, letter: value, tileNumber: Number(number) });
                    return; // guess_result handler completes this
                }

                const result = await submitGuess(value, number);
                if (!result) {
                    input.disabled = false;
                    input.value = '';
                    return;
                }
                currentHearts = result.hearts;
                updateHeartCount(currentHearts);

                if (result.correct) {
                    input.value = value;
                    fillAllBoxesWithNumber(number, value);
                    pressSound();
                    announce('Correct letter.');
                    focusNextInput(input, '.main-input');
                } else {
                    wrongSound();
                    announce(result.gameOver ? 'Game over.' : `Wrong letter. ${result.hearts} ${result.hearts === 1 ? 'heart' : 'hearts'} remaining.`);
                    input.classList.add('is-wrong');
                    setTimeout(() => {
                        input.classList.remove('is-wrong');
                        input.value = '';
                        if (!result.gameOver) {
                            input.disabled = false;
                            input.focus(); // disabling during the guess dropped focus
                        }
                    }, 300);
                    if (result.gameOver) showGameOver(result.phrase || '', result.explanation || '', result.source);
                }
            });
            
            input.addEventListener('keydown', function(e) {
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    focusAdjacentInput(this, '.main-input', 1);
                } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    focusAdjacentInput(this, '.main-input', -1);
                } else if (e.key === 'Backspace' && !this.value) {
                    const number = this.dataset.number;
                    clearAllBoxesWithNumber(number);
                    const allInputs = document.querySelectorAll('.main-input');
                    let prev = null;
                    for (let i = 0; i < allInputs.length; i++) {
                        if (allInputs[i] === this && i > 0) {
                            prev = allInputs[i - 1];
                            break;
                        }
                    }
                    if (prev && !prev.disabled) {
                        prev.value = '';
                        prev.focus();
                    }
                }
            });
            
            inputcont.appendChild(input);

            const number = document.createElement('span');
            number.className = 'tile-number';
            number.textContent = tileNumber;
            inputcont.appendChild(number);

            wordDiv.appendChild(inputcont);
            letterindex++;
        }
    }

    const oldContainer = document.querySelector('.containerofinputs');
    if (oldContainer) oldContainer.remove();
    factcont.appendChild(containerofinputs);
    factcont.style.display = 'flex';
    factcont.style.justifyContent = 'center';
    factcont.style.alignItems = 'center';
}

// ==================== CREATE HINTS ====================

function createHintsForPhrase() {
    if (!hintcont) return;
    hintcont.innerHTML = '';
    if (!currentHints || currentHints.length === 0) {
        const p = document.createElement('p');
        p.className = 'no-hints';
        p.textContent = 'No hints available';
        hintcont.appendChild(p);
        return;
    }

    const data = { hints: currentHints };
    const title = document.createElement('h3');
    title.textContent = '💡 Solve the Hints';
    title.className = 'hint-title';
    hintcont.appendChild(title);
    
    data.hints.forEach((hint) => {
        // Server sends wordLength + per-letter tile numbers, never the word itself.
        const wordLength = hint.wordLength || (hint.word ? hint.word.length : 0);
        const letterNumbers = hint.letterNumbers || [];
        const explanation = hint.explanation;
        
        const wordContainer = document.createElement('div');
        wordContainer.className = 'hintwords hint-card';
        hintcont.appendChild(wordContainer);
        
        wordContainer.addEventListener('click', function(e) {
            if (e.target === this || e.target.closest('.hint-explanation') || e.target.closest('.hint-word-display')) {
                clearHighlights();
            }
        });
        
        const explanationSpan = document.createElement('div');
        explanationSpan.className = 'hint-explanation';
        explanationSpan.textContent = `📖 ${explanation}`;
        // styling via .hint-explanation class (existing CSS)
        wordContainer.appendChild(explanationSpan);
        
        const wordDisplay = document.createElement('div');
        wordDisplay.className = 'hint-word-display';
        // styling via .hint-word-display class
        
        for (let i = 0; i < wordLength; i++) {
            const tileNumber = letterNumbers[i] || 0;
            if (!tileNumber) {
                const spaceSpan = document.createElement('span');
                spaceSpan.className = 'hint-space';
                wordDisplay.appendChild(spaceSpan);
            } else {
                const letterBox = document.createElement('div');
                letterBox.className = 'hint-letterbox';
                
                const box = document.createElement('input');
                box.type = "text";
                box.maxLength = 1;
                box.value = "";
                box.className = 'hint-input';
                box.autocomplete = "off";
                box.dataset.number = tileNumber;
                box.setAttribute('aria-label', `Hint letter ${i + 1}, tile ${tileNumber}`);
                
                box.addEventListener('click', function(e) {
                    const number = this.dataset.number;
                    clearHighlights();
                    highlightMatchingBoxes(number);
                this.classList.add('is-selected');
                    e.stopPropagation();
                });
                
                box.addEventListener('input', async function() {
                    const input = this;
                    const value = input.value.toUpperCase();
                    const number = input.dataset.number;
                    if (!value) return;
                    if (!/^[A-Z]$/.test(value)) {
                        input.value = '';
                        return;
                    }
                    input.disabled = true;

                    if (isMultiplayer) {
                        pendingGuessInput = input;
                        socket.emit('multiplayer_guess', { gameId: multiplayerGameId, letter: value, tileNumber: Number(number) });
                        return;
                    }

                    const result = await submitGuess(value, number);
                    if (!result) {
                        input.disabled = false;
                        input.value = '';
                        return;
                    }
                    currentHearts = result.hearts;
                    updateHeartCount(currentHearts);

                    if (result.correct) {
                        input.value = value;
                        input.disabled = true;
                        fillAllBoxesWithNumber(number, value);
                        pressSound();
                        announce('Correct letter.');
                        focusNextInput(input, '.hint-input', wordContainer);
                    } else {
                        wrongSound();
                        announce(result.gameOver ? 'Game over.' : `Wrong letter. ${result.hearts} ${result.hearts === 1 ? 'heart' : 'hearts'} remaining.`);
                        input.classList.add('is-wrong');
                        setTimeout(() => {
                            input.classList.remove('is-wrong');
                            input.value = '';
                            if (!result.gameOver) {
                                input.disabled = false;
                                input.focus();
                            }
                        }, 300);
                        if (result.gameOver) showGameOver(result.phrase || '', result.explanation || '', result.source);
                    }
                });
                
                box.addEventListener('keydown', function(e) {
                    if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        focusAdjacentInput(this, '.hint-input', 1, wordContainer);
                    } else if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        focusAdjacentInput(this, '.hint-input', -1, wordContainer);
                    } else if (e.key === 'Backspace' && !this.value) {
                        const number = this.dataset.number;
                        clearAllBoxesWithNumber(number);
                        const allBoxes = wordContainer.querySelectorAll('.hint-input');
                        let prevBox = null;
                        for (let i = 0; i < allBoxes.length; i++) {
                            if (allBoxes[i] === this && i > 0) {
                                prevBox = allBoxes[i - 1];
                                break;
                            }
                        }
                        if (prevBox) prevBox.focus();
                    }
                });
                
                letterBox.appendChild(box);
                
                const numberSpan = document.createElement('span');
                numberSpan.className = 'hint-number';
                // styling via .hint-number class (set above as className)
                numberSpan.textContent = tileNumber || '?';
                letterBox.appendChild(numberSpan);
                
                wordDisplay.appendChild(letterBox);
            }
        }
        wordContainer.appendChild(wordDisplay);
    });
}

// ==================== CHECK COMPLETION ====================

function checkPhraseCompleteFromHints() {
    if (isMultiplayer) return; // multiplayer ends via winner/loser socket events, not /api/game/complete
    const allInputs = document.querySelectorAll('.main-input');
    let allFilled = true;
    let filledCount = 0;
    let totalCount = allInputs.length;
    
    for (const input of allInputs) {
        if (!input.value && !input.disabled) {
            allFilled = false;
            break;
        }
        if (input.value) filledCount++;
    }
    
    console.log(`📊 Filled ${filledCount}/${totalCount} letters`);
    
    if (allFilled) {
        console.log('🎉 All letters filled! Completing level...');
        allInputs.forEach(input => input.disabled = true);
        setTimeout(() => completeLevel(), 500);
    }
}

// ==================== COMPLETE LEVEL ====================

async function completeLevel() {
    try {
        const response = await fetch('/api/game/complete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: gameSessionId })
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Server error');
        
        if (data.levelComplete) {
            if (data.gameComplete) {
                showGameComplete(data.score, data.timeTaken, data.explanation, data.source);
            } else {
                if (data.positionNumbers) positionNumbers = data.positionNumbers;
                if (data.hints) currentHints = data.hints;
                if (data.nextLevel) currentLevel = data.nextLevel;
                if (data.hearts !== undefined) currentHearts = data.hearts;
                showLevelComplete(data.nextLevel, data.score, data.explanation, data.source);
            }
        }
    } catch (error) {
        console.error('Complete level error:', error);
        alert('Failed to complete level. Please try again.');
        const allInputs = document.querySelectorAll('.main-input');
        allInputs.forEach(input => {
            if (!input.value) input.disabled = false;
        });
    }
}

// ==================== SOCKET.IO ====================

let socket = null;

function initializeSocket() {
    // No auth payload needed: the httpOnly cookie is sent with the handshake.
    socket = io(window.location.origin);
    
    socket.on('connect', () => {
        console.log('🔌 Socket connected');
    });
    
    socket.on('connect_error', (error) => {
        console.error('❌ Socket connection error:', error);
        if (error.message === 'Authentication required' || error.message === 'Invalid token') {
            forceLogout();
        }
    });
    
    socket.on('disconnect', () => {
        console.log('🔌 Socket disconnected');
    });
    
    socket.on('new message', (data) => {
        const messages = document.getElementById('messages');
        appendChatMessage(messages, data.user, data.message);
        messages.scrollTop = messages.scrollHeight;
    });

    socket.on('load messages', (receivedMessages) => {
        const messages = document.getElementById('messages');
        messages.innerHTML = '';
        receivedMessages.forEach((message) => {
            appendChatMessage(messages, message.user, message.message);
        });
        messages.scrollTop = messages.scrollHeight;
    });
    
    socket.on('match found', (data) => {
        console.log('🎯 Match found! Opponent:', data.opponentname);
        opponentName = data.opponentname;
        multiplayerGameId = data.gameId;
        isMultiplayer = true;
        positionNumbers = data.positionNumbers || [];
        currentHints = data.hints || [];
        document.getElementById('findtext').style.display = 'none';
        document.getElementById('loading').style.display = 'none';
        document.getElementById('goback').style.display = 'none';
        startMultiplayerGame();
    });
    
    socket.on('winner', (data) => {
        showMultiplayerWin(data.phrase, data.explanation, data.time);
    });
    
    socket.on('loser', (data) => {
        showMultiplayerLoss(data.winner, data.phrase, data.explanation);
    });
    
    socket.on('opponent_disconnected', () => {
        alert('Your opponent disconnected!');
        mainmenus();
    });

    socket.on('match_timeout', () => {
        alert('Match timed out due to inactivity.');
        mainmenus();
    });

    socket.on('matchmaking_timeout', () => {
        alert('No opponent found. Please try again.');
        mainmenus();
    });
    
    socket.on('guess_result', (data) => {
        const pending = pendingGuessInput;
        pendingGuessInput = null;
        if (data.correct) {
            if (data.letter && data.positions) {
                data.positions.forEach(pos => fillLetter(pos, data.letter));
            }
            announce('Correct letter.');
            if (pending && data.letter) {
                pending.value = data.letter;
                pending.disabled = true;
                // Also fill any other boxes sharing this tile number (e.g. hint boxes).
                if (pending.dataset.number) fillAllBoxesWithNumber(pending.dataset.number, data.letter);
                pressSound();
                if (pending.classList.contains('hint-input')) {
                    focusNextInput(pending, '.hint-input', pending.closest('.hintwords') || undefined);
                } else {
                    focusNextInput(pending, '.main-input');
                }
            }
        } else if (pending) {
            announce('Wrong letter.');
            pending.disabled = false;
            pending.value = '';
            pending.classList.add('is-wrong');
            wrongSound();
            setTimeout(() => {
                pending.classList.remove('is-wrong');
                pending.focus();
            }, 300);
        }
    });
}

// ==================== AUTHENTICATION ====================

function showregister() {
    loginform.style.display = 'none';
    registerform.style.display = 'flex';
    loginform.reset();
    document.getElementById('loginError').textContent = '';
}

function showlogin() {
    loginform.style.display = 'flex';
    registerform.style.display = 'none';
    registerform.reset();
    document.getElementById('usernameError').textContent = '';
    document.getElementById('passwordError').textContent = '';
}

// Password strength meter (mirrors the server's 10+ character rule).
function updatePasswordStrength(value) {
    const fill = document.getElementById('strengthFill');
    const text = document.getElementById('passwordStrength');
    if (!fill || !text) return;

    let score = 0;
    if (value.length >= 10) score++;
    if (value.length >= 14) score++;
    if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
    if (/\d/.test(value) && /[^A-Za-z0-9]/.test(value)) score++;
    if (/password|1234|qwerty|letmein/i.test(value)) score = Math.max(0, score - 1);
    score = Math.min(4, score);

    fill.className = 'strength-fill strength-' + score;
    text.textContent = value
        ? 'Password strength: ' + ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'][score]
        : '';
}

const registerPasswordInput = document.getElementById('registerPassword');
if (registerPasswordInput) {
    registerPasswordInput.addEventListener('input', e => updatePasswordStrength(e.target.value));
}

// Show/hide password toggles (login + register). Type="button" so they
// never submit; Enter in the password field still submits natively.
document.querySelectorAll('.password-toggle').forEach(toggle => {
    toggle.addEventListener('click', () => {
        const input = toggle.closest('form')?.querySelector('input[name="password"]');
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        toggle.textContent = show ? 'Hide' : 'Show';
        toggle.setAttribute('aria-pressed', String(show));
        toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        input.focus();
    });
});

document.getElementById('registerform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = e.target.username.value;
    const password = e.target.password.value;
    const usernameErrorDiv = document.getElementById('usernameError');
    const passwordErrorDiv = document.getElementById('passwordError');
    usernameErrorDiv.textContent = '';
    passwordErrorDiv.textContent = '';
    
    try {
        const response = await fetch('/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const result = await response.json();
        if (!response.ok) {
            if (result.error && result.error.includes('Username')) {
                usernameErrorDiv.textContent = result.error;
            } else {
                passwordErrorDiv.textContent = result.error || 'Registration failed';
            }
        } else {
            alert('Registration successful!');
            showlogin();
        }
    } catch {
        passwordErrorDiv.textContent = 'An unexpected error occurred';
    }
});

// ==================== LOGIN FORM ====================

document.getElementById('loginform').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const username = e.target.username.value;
    const password = e.target.password.value;
    const loginErrorDiv = document.getElementById('loginError');
    loginErrorDiv.textContent = '';
    
    try {
        const response = await fetch('/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await response.json();
        if (!response.ok) {
            loginErrorDiv.textContent = data.error || 'Invalid username or password';
            return;
        }
        
        // The server set an httpOnly auth cookie; we never see or store the token.
        
        console.log('✅ Login successful!');
        showgame();
        initializeSocket();
        playBackgroundMusic();
    } catch (err) {
        loginErrorDiv.textContent = 'An unexpected error occurred';
        console.error('Login error:', err);
    }
});

function showgame() {
    fullcontainer.style.display = 'none';
    container.style.display = 'flex';
    mainmenu.style.display = ''; // clear inline so the stylesheet's grid layout applies
    focusFirstMenuButton();
}

// ==================== GAME FUNCTIONS ====================

// Reload recovery: rebuild an in-progress solo run from the server-side
// session (the phrase itself is never sent; solved tiles are replayed).
async function resumeSavedGame() {
    const savedId = localStorage.getItem('gameSessionId');
    if (!savedId) return;
    try {
        const res = await fetch(`/api/game/session/${encodeURIComponent(savedId)}`);
        if (!res.ok) throw new Error('Session not resumable');
        const data = await res.json();

        gameSessionId = data.sessionId;
        currentLevel = data.level;
        currentHearts = data.hearts;
        isMultiplayer = false;
        positionNumbers = data.positionNumbers;
        currentHints = data.hints;

        mainmenu.style.display = 'none';
        bodydiags.style.display = 'none';
        const gamecontainers = document.querySelector('.gamecontainers');
        gamecontainers.style.display = '';
        gamecontainers.style.opacity = 1;
        headtext.textContent = 'Level: ' + currentLevel;

        createBoxes();
        for (const tile of data.solvedTiles || []) {
            fillAllBoxesWithNumber(String(tile.number), tile.letter);
        }
        updateHeartCount(currentHearts);
        createHintsForPhrase();
        const elapsed = data.startTime ? Math.max(0, Math.floor((Date.now() - new Date(data.startTime).getTime()) / 1000)) : 0;
        startTimer(elapsed);
        console.log(`✅ Resumed saved game at level ${currentLevel}`);
    } catch (err) {
        console.log('ℹ️ Saved game could not be resumed:', err.message);
        localStorage.removeItem('gameSessionId');
    }
}

async function startGame() {
    try {
        const response = await fetch('/api/game/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        if (response.status === 401) {
            alert('Session expired. Please login again.');
            forceLogout();
            return;
        }
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to start game');
        
        gameSessionId = data.sessionId;
        localStorage.setItem('gameSessionId', gameSessionId); // reload recovery (not sensitive)
        currentLevel = data.level;
        currentHearts = data.hearts;
        isMultiplayer = false;
        
        if (data.positionNumbers) positionNumbers = data.positionNumbers;
        if (data.hints) currentHints = data.hints;
        
        mainmenu.style.transition = "opacity 1s ease";
        mainmenu.style.opacity = 0;
        setTimeout(() => mainmenu.style.display = "none", 1000);
        
        const gamecontainers = document.querySelector('.gamecontainers');
        bodydiags.style.display = 'none';
        gamecontainers.style.display = ''; // stylesheet's flex column layout applies
        gamecontainers.style.opacity = 1;
        headtext.innerHTML = 'Level: ' + currentLevel;
        
        createBoxes();
        updateHeartCount(currentHearts);
        createHintsForPhrase();
        startTimer();
        playBackgroundMusic();
    } catch (error) {
        console.error('Error starting game:', error);
        alert('Failed to start game. Please try again.');
    }
}

function updateHeartCount(hearts) {
    const heartElements = document.querySelectorAll('.heart');
    for (let i = 0; i < heartElements.length; i++) {
        heartElements[i].style.visibility = i < hearts ? 'visible' : 'hidden';
    }
    if (hearts === 0) {
        unclickable2.style.display = "block";
        gameover.style.display = ''; // stylesheet flex layout applies
        gameoversound();
        bgmusic.pause();
    }
}

// ==================== LEVEL / GAME COMPLETE ====================

function sourceCredit(source) {
    return source === 'Wikipedia' ? ' Source: Wikipedia (CC BY-SA).' : '';
}

function showLevelComplete(nextLevel, score, explanation, source) {
    const successcont = document.querySelector('.success');
    const bodydiags = document.getElementById('bodydiags');
    if (!successcont) return;
    
    successcont.style.display = ''; // stylesheet flex modal layout applies
    bodydiags.style.display = 'block';
    const gamecontainers = document.querySelector('.gamecontainers');
    if (gamecontainers) gamecontainers.style.display = 'none';
    currentLevel = nextLevel;
    
    const SuccessPhrase = document.querySelector('.SuccessPhrase');
    const explanationbox = document.querySelector('.explanationbox');
    if (SuccessPhrase) SuccessPhrase.textContent = 'Level ' + (nextLevel - 1) + ' Complete! 🎉';
    if (explanationbox) explanationbox.textContent = (explanation ? explanation + ' ' : '') + 'Score: ' + score + ' | Ready for Level ' + nextLevel + sourceCredit(source);
    announce(`Level ${nextLevel - 1} complete. Score ${score}. Ready for level ${nextLevel}.`);
    successSound();
}

function showGameComplete(score, time, explanation, source) {
    localStorage.removeItem('gameSessionId');
    const successcont = document.querySelector('.success');
    const bodydiags = document.getElementById('bodydiags');
    successcont.style.display = ''; // stylesheet flex modal layout applies
    bodydiags.style.display = 'block';
    const gamecontainers = document.querySelector('.gamecontainers');
    if (gamecontainers) gamecontainers.style.display = 'none';
    
    const SuccessPhrase = document.querySelector('.SuccessPhrase');
    const explanationbox = document.querySelector('.explanationbox');
    SuccessPhrase.textContent = '🎉 YOU WIN! 🎉';
    explanationbox.textContent = (explanation ? explanation + ' ' : '') + 'Time: ' + time + ' | Score: ' + score + ' | You completed all 10 levels!' + sourceCredit(source);
    announce(`You win! Completed all 10 levels in ${time} with score ${score}.`);
    stopTimer();
    playCompleteAudio();
}

function showGameOver(phrase, explanation, source) {
    localStorage.removeItem('gameSessionId');
    unclickable2.style.display = "block";
    gameover.style.display = ''; // stylesheet flex layout applies
    document.querySelector('.gamecontainers').style.display = 'none';
    const gameOverPhrase = document.getElementById('gameOverPhrase');
    if (gameOverPhrase) gameOverPhrase.textContent = 'The phrase was: ' + phrase + (explanation ? ' — ' + explanation : '') + sourceCredit(source);
    announce('Game over. The phrase was: ' + phrase);
    stopTimer();
    gameoversound();
    bgmusic.pause();
}

function startnext() {
    const containerofinputs = document.querySelector('.containerofinputs');
    if (containerofinputs) containerofinputs.remove();
    document.querySelector('.success').style.display = 'none';
    document.getElementById('bodydiags').style.display = 'none';
    const gamecontainers = document.querySelector('.gamecontainers');
    if (gamecontainers) {
        gamecontainers.style.display = ''; // stylesheet's flex column layout applies
        gamecontainers.style.opacity = 1;
    }
    headtext.innerHTML = 'Level: ' + currentLevel;
    createBoxes();
    updateHeartCount(currentHearts);
    createHintsForPhrase();
}

function fillLetter(position, letter) {
    const inputs = document.querySelectorAll('.main-input');
    for (const input of inputs) {
        if (parseInt(input.dataset.position) === position) {
            input.value = letter;
            input.classList.add('is-correct');
            input.disabled = true;
        }
    }
}

// ==================== MULTIPLAYER ====================

function startMultiplayerGame() {
    const gamecontainers = document.querySelector('.gamecontainers');
    bodydiags.style.display = 'none'; // matchmaking backdrop must not cover the hint deck
    gamecontainers.style.display = ''; // stylesheet's flex column layout applies
    gamecontainers.style.opacity = 1;
    headtext.textContent = 'Multiplayer vs ' + opponentName;
    mainmenu.style.display = 'none';
    createBoxes();
    createHintsForPhrase();
    updateHeartCount(500);
    startTimer();
}

function showMultiplayerWin(phrase, explanation, time) {
    const winnercont = document.querySelector(".win");
    winnercont.style.display = ''; // stylesheet flex modal layout applies
    document.querySelector('.gamecontainers').style.display = 'none';
    const winPhrase = document.getElementById('winPhrase');
    if (winPhrase) winPhrase.textContent = 'The phrase was: ' + phrase + (explanation ? ' — ' + explanation : '');
    const winTime = document.getElementById('winTime');
    if (winTime) winTime.textContent = 'Time: ' + time;
    stopTimer();
    playCompleteAudio();
}

function showMultiplayerLoss(winner, phrase, explanation) {
    const losercont = document.querySelector(".loss");
    losercont.style.display = ''; // stylesheet flex modal layout applies
    document.querySelector('.gamecontainers').style.display = 'none';
    const lossPhrase = document.getElementById('lossPhrase');
    if (lossPhrase) lossPhrase.textContent = 'The phrase was: ' + phrase + (explanation ? ' — ' + explanation : '');
    const lossWinner = document.getElementById('lossWinner');
    if (lossWinner) lossWinner.textContent = 'Winner: ' + winner;
    stopTimer();
}

function findmatch() {
    mainmenu.style.display = 'none';
    bodydiags.style.display = 'block';
    document.getElementById('findtext').style.display = 'block';
    document.getElementById('loading').style.display = 'block';
    document.getElementById('goback').style.display = 'block';
    document.getElementById('goback')?.focus({ preventScroll: true });
    if (socket) {
        socket.emit('addmatch');
    } else {
        alert('Please login first');
        forceLogout();
    }
}

function dcmatch() {
    if (socket) socket.emit('dcmatch');
    mainmenus();
}

// (Removed createGameUI: it appended an empty container, so multiplayer
// rendered no letter boxes at all. createBoxes() now handles both modes.)

// ==================== TIMER ====================

function startTimer(initialSeconds = 0) {
    clearInterval(timerInterval); // avoid stacking intervals on restart
    seconds = initialSeconds % 60;
    minutes = Math.floor(initialSeconds / 60);
    formattedTime = padNumber(minutes) + ':' + padNumber(seconds);
    timerInterval = setInterval(() => {
        seconds++;
        if (seconds === 60) {
            seconds = 0;
            minutes++;
        }
        formattedTime = padNumber(minutes) + ':' + padNumber(seconds);
        const timerDisplay = document.getElementById('timerDisplay');
        if (timerDisplay) timerDisplay.textContent = formattedTime;
    }, 1000);
}

function stopTimer() {
    clearInterval(timerInterval);
}

function padNumber(number) {
    return (number < 10) ? '0' + number : number;
}

// ==================== AUDIO FUNCTIONS ====================

// audio.play() returns a promise that rejects when autoplay is blocked
// (e.g. no prior user gesture, or a mere mouseover hover). Swallow the
// rejection everywhere so it never surfaces as an uncaught error.
// The mute toggle gates ALL sound (music + SFX) here, and persists.
let soundMuted = localStorage.getItem('muted') === '1';

function playSafely(audio) {
    if (soundMuted) return;
    try {
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
}

if (soundMuted) {
    bgmusic.pause();
    muteToggle.style.backgroundImage = 'url(images/mute.png)';
    muteToggle.setAttribute('aria-pressed', 'true');
    muteToggle.setAttribute('aria-label', 'Unmute sound');
}

function playBackgroundMusic() {
    playSafely(bgmusic);
}

function pressSound() {
    try { const audio = new Audio('sounds/press.wav'); playSafely(audio); } catch {}
}
function wrongSound() {
    try { const audio = new Audio('sounds/wrong.wav'); playSafely(audio); } catch {}
}
function successSound() {
    try { const audio = new Audio('sounds/success.wav'); playSafely(audio); } catch {}
}
function gameoversound() {
    try { 
        const audio = new Audio('sounds/lose.mp3');
        audio.volume = 0.3;
        audio.loop = true;
        playSafely(audio);
    } catch {}
}
function playCompleteAudio() {
    try { const audio = new Audio('sounds/complete.mp3'); playSafely(audio); } catch {}
}
function buttonclicksound() {
    try { const audio = new Audio('sounds/btnclick.wav'); playSafely(audio); } catch {}
}

// ==================== UI FUNCTIONS ====================

function mainmenus() {
    localStorage.removeItem('gameSessionId'); // intentional exit abandons the saved run
    stopTimer();
    buttonclicksound();
    if (socket) {
        socket.emit('dcmatch');
        if (isMultiplayer) socket.emit('leave_game'); // end the match server-side + notify opponent
    }
    currentHearts = 5;
    currentLevel = 1;
    isMultiplayer = false;
    multiplayerGameId = null;
    opponentName = null;
    
    const containerofinputs = document.querySelector('.containerofinputs');
    if (containerofinputs) containerofinputs.remove();
    
    const gamecontainers = document.querySelector('.gamecontainers');
    if (gamecontainers) gamecontainers.style.display = 'none';
    const successEl = document.querySelector('.success');
    if (successEl) successEl.style.display = 'none';
    const lossEl = document.querySelector('.loss');
    if (lossEl) lossEl.style.display = 'none';
    const winEl = document.querySelector('.win');
    if (winEl) winEl.style.display = 'none';
    const gameoverEl = document.getElementById('gameover');
    if (gameoverEl) gameoverEl.style.display = 'none';
    const findtextEl = document.getElementById('findtext');
    if (findtextEl) findtextEl.style.display = 'none';
    const loadingEl = document.getElementById('loading');
    if (loadingEl) loadingEl.style.display = 'none';
    const gobackEl = document.getElementById('goback');
    if (gobackEl) gobackEl.style.display = 'none';
    if (leaderboardcont) leaderboardcont.style.display = 'none';
    if (endbox) endbox.style.display = 'none';
    if (unclickable2) unclickable2.style.display = 'none';
    if (mainmenu) {
        mainmenu.style.display = ''; // clear inline so the stylesheet's grid layout applies
        mainmenu.style.opacity = 1;
    }
    if (bodydiags) bodydiags.style.display = 'none';
    updateHeartCount(5);
    focusFirstMenuButton();
}

function restart() {
    buttonclicksound();
    mainmenus();
    startGame();
}

function showleaderboard() {
    mainmenu.style.display = 'none';
    bodydiags.style.display = 'block';
    leaderboardcont.style.display = ''; // stylesheet grid layout applies
    displayLeaderboard();
}

let leaderboardData = [];
let leaderboardSortByTime = false;

function timeStringToSeconds(t) {
    if (!t || t === 'null') return Infinity;
    const [m, s] = t.split(':').map(Number);
    return (m || 0) * 60 + (s || 0);
}

function renderLeaderboard() {
    const sorted = [...leaderboardData].sort((a, b) =>
        leaderboardSortByTime
            ? timeStringToSeconds(a.bestTime) - timeStringToSeconds(b.bestTime)
            : (b.MMR || 0) - (a.MMR || 0)
    );
    const top10Divs = document.querySelectorAll('.top10');
    top10Divs.forEach(div => { div.textContent = ''; div.classList.remove('leaderboard-empty'); });

    let displayed = 0;
    for (let i = 0; i < sorted.length && displayed < top10Divs.length; i++) {
        const entry = sorted[i];
        if ((!entry.bestTime || entry.bestTime === 'null') && entry.MMR === 0) continue;

        // Built with textContent (not innerHTML + username interpolation) to prevent stored XSS.
        const topDiv = top10Divs[displayed];
        const nameP = document.createElement('p');
        nameP.className = 'leadname';
        nameP.textContent = entry.username;
        const rankDiv = document.createElement('div');
        rankDiv.className = 'rank';
        rankDiv.textContent = 'Rank';
        const rankNum = document.createElement('div');
        rankNum.className = 'ranknum';
        rankNum.textContent = i + 1;
        nameP.appendChild(rankDiv);
        nameP.appendChild(rankNum);
        const timeP = document.createElement('p');
        timeP.className = 'time';
        timeP.textContent = `Time: ${entry.bestTime || '--:--'} | MMR: ${entry.MMR}`;
        topDiv.appendChild(nameP);
        topDiv.appendChild(timeP);
        displayed++;
    }

    // Hide unused slots instead of showing empty cards.
    top10Divs.forEach((div, i) => { div.style.display = i < displayed ? '' : 'none'; });

    if (displayed === 0 && top10Divs[0]) {
        top10Divs[0].style.display = '';
        top10Divs[0].classList.add('leaderboard-empty');
        top10Divs[0].textContent = 'No rankings yet — finish a game (or win a multiplayer match) to claim the top spot!';
    }

    const databtn = document.getElementById('databtn');
    if (databtn) databtn.textContent = leaderboardSortByTime ? 'MMR' : 'BEST TIME';
}

// Bound to the "BEST TIME" button in index.html (was previously undefined).
function changedata() {
    leaderboardSortByTime = !leaderboardSortByTime;
    renderLeaderboard();
}

async function displayLeaderboard() {
    try {
        const response = await fetch('/api/leaderboard');
        leaderboardData = await response.json();
        renderLeaderboard();
    } catch (error) {
        console.error('Error fetching leaderboard:', error);
    }
}

function closetab() {
    location.reload();
}

// ==================== LOGOUT (CLEAN) ====================

function forceLogout() {
    console.log("🚪 Logging out...");

    // Clear the httpOnly auth cookie server-side (best effort).
    localStorage.removeItem('gameSessionId');
    fetch('/logout', { method: 'POST' }).catch(() => {});

    if (socket) {
        socket.disconnect();
        socket = null;
    }

    stopTimer();
    bgmusic.pause();

    currentHearts = 5;
    currentLevel = 1;
    isMultiplayer = false;
    multiplayerGameId = null;
    opponentName = null;

    document.querySelectorAll('.containerofinputs').forEach(el => el.remove());

    const gamecontainers = document.querySelector('.gamecontainers');
    if (gamecontainers) gamecontainers.style.display = 'none';
    const successEl = document.querySelector('.success');
    if (successEl) successEl.style.display = 'none';
    const lossEl = document.querySelector('.loss');
    if (lossEl) lossEl.style.display = 'none';
    const winEl = document.querySelector('.win');
    if (winEl) winEl.style.display = 'none';
    const gameoverEl = document.getElementById('gameover');
    if (gameoverEl) gameoverEl.style.display = 'none';
    const leaderboardEl = document.querySelector('.leaderboardcont');
    if (leaderboardEl) leaderboardEl.style.display = 'none';
    const endboxEl = document.querySelector('.gameend');
    if (endboxEl) endboxEl.style.display = 'none';
    const unclickable2El = document.querySelector('.unclickable2');
    if (unclickable2El) unclickable2El.style.display = 'none';
    const findtextEl = document.getElementById('findtext');
    if (findtextEl) findtextEl.style.display = 'none';
    const loadingEl = document.getElementById('loading');
    if (loadingEl) loadingEl.style.display = 'none';
    const gobackEl = document.getElementById('goback');
    if (gobackEl) gobackEl.style.display = 'none';

    fullcontainer.style.display = 'flex';
    container.style.display = 'none';
    loginform.style.display = 'flex';
    registerform.style.display = 'none';
    mainmenu.style.display = 'none';
    bodydiags.style.display = 'none';

    updateHeartCount(5);
    loginform.reset();
    document.getElementById('loginError').textContent = '';

    console.log('✅ Logged out successfully');
}

// ==================== MUSIC CONTROLS ====================

bgmusic.volume = 0.2;
muteToggle.addEventListener('click', () => {
    soundMuted = !soundMuted;
    localStorage.setItem('muted', soundMuted ? '1' : '0');
    muteToggle.style.backgroundColor = 'white';
    if (soundMuted) {
        bgmusic.pause();
        muteToggle.style.backgroundImage = 'url(images/mute.png)';
    } else {
        playBackgroundMusic();
        muteToggle.style.backgroundImage = 'url(images/unmute.png)';
    }
    muteToggle.setAttribute('aria-pressed', String(soundMuted));
    muteToggle.setAttribute('aria-label', soundMuted ? 'Unmute sound' : 'Mute sound');
});

// ==================== CHAT ====================

// Deterministic per-user color (readable on the dark chat panel).
const CHAT_USER_COLORS = ['#ffd34d', '#6ee7a0', '#7dd3fc', '#f9a8d4', '#c4b5fd', '#fca5a5', '#67e8f9', '#fde68a'];

function chatUserColor(username) {
    let hash = 0;
    for (const ch of String(username)) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
    return CHAT_USER_COLORS[hash % CHAT_USER_COLORS.length];
}

// Builds "<colored user>: <message>" with textContent only (no HTML injection).
function appendChatMessage(messagesEl, user, message) {
    const item = document.createElement('li');
    const userSpan = document.createElement('span');
    userSpan.className = 'chat-user';
    userSpan.style.color = chatUserColor(user);
    userSpan.textContent = user + ': ';
    const textSpan = document.createElement('span');
    textSpan.textContent = message;
    item.append(userSpan, textSpan);
    messagesEl.appendChild(item);
}

document.addEventListener('DOMContentLoaded', function() {
    const messageInput = document.getElementById('messageInput');
    const sendButton = document.getElementById('sendButton');
    sendButton.onclick = function() {
        const message = messageInput.value.trim();
        if (message && socket) {
            socket.emit('new message', { message: message });
            messageInput.value = '';
        }
    };
    messageInput.addEventListener('keypress', function(e) {
        if (e.key === 'Enter') sendButton.click();
    });

    const chatCollapse = document.getElementById('chatCollapse');
    if (chatCollapse) {
        chatCollapse.addEventListener('click', function() {
            const box = document.querySelector('.textbox');
            if (!box) return;
            const collapsed = box.classList.toggle('is-collapsed');
            chatCollapse.setAttribute('aria-expanded', String(!collapsed));
            chatCollapse.setAttribute('aria-label', collapsed ? 'Expand chat' : 'Collapse chat');
            chatCollapse.textContent = collapsed ? '▸' : '▾';
        });
    }
});

// ==================== AUTO-LOGIN CHECK ====================

document.addEventListener('DOMContentLoaded', async function() {
    try {
        // Session lives in the httpOnly cookie; the readable authSession
        // marker tells us one likely exists, so first visits skip the
        // validate call instead of logging a doomed 401.
        if (!/(^|;\s*)authSession=1(;|$)/.test(document.cookie)) {
            throw new Error('No active session');
        }
        const res = await fetch('/api/auth/validate');
        if (!res.ok) throw new Error('No active session');

        console.log("✅ Auto-login successful!");
        showgame();
        initializeSocket();
        playBackgroundMusic();
        await resumeSavedGame();

    } catch (err) {
        console.log("ℹ️ No active session:", err.message);
        fullcontainer.style.display = 'flex';
        container.style.display = 'none';
        loginform.style.display = 'flex';
        registerform.style.display = 'none';
        mainmenu.style.display = 'none';
        bodydiags.style.display = 'none';
    }
    
    const buttons = document.querySelectorAll('button:not(#muteToggle)');
    const hoverSound = new Audio('sounds/hoversound.wav');
    buttons.forEach(button => {
        button.addEventListener('mouseover', () => { playSafely(hoverSound); });
        button.addEventListener('click', buttonclicksound);
    });
});

// ==================== LETTER RAIN BACKGROUND ====================
// Subtle A-Z letters drifting down behind the UI (canvas layer in style.css).
// Honors prefers-reduced-motion: never starts while the system requests
// reduced motion, and stops/starts live if that setting changes.
function initLetterRain() {
    const canvas = document.createElement('canvas');
    canvas.className = 'letter-rain';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const randomLetter = () => LETTERS[Math.floor(Math.random() * LETTERS.length)];
    let columns = [];
    let rafId = null;
    let lastTs = 0;

    function resize() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
        const count = Math.max(6, Math.floor(window.innerWidth / 110));
        columns = Array.from({ length: count }, () => ({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            speed: 0.35 + Math.random() * 0.8,
            tile: 30 + Math.random() * 12,
            alpha: 0.35 + Math.random() * 0.4,
            char: randomLetter(),
        }));
    }

    function step(ts) {
        rafId = requestAnimationFrame(step);
        if (ts - lastTs < 50) return; // ~20fps is plenty for drifting letters
        lastTs = ts;
        // Fade previous frame instead of clearing, leaving short trails.
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = 'source-over';
        for (const col of columns) {
            // Draw a falling letter tile: dark rounded chip, white glyph.
            ctx.save();
            ctx.globalAlpha = col.alpha;
            ctx.translate(col.x, col.y);
            const half = col.tile / 2;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(-half, -half, col.tile, col.tile, 6);
            else ctx.rect(-half, -half, col.tile, col.tile);
            ctx.fillStyle = 'rgba(4, 34, 46, 0.55)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = '#ffffff';
            ctx.font = `600 ${Math.round(col.tile * 0.55)}px Fredoka, Arial, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(col.char, 0, 1);
            ctx.restore();
            col.y += col.speed * 2;
            if (col.y > canvas.height + col.tile) {
                col.y = -col.tile;
                col.x = Math.random() * canvas.width;
                col.char = randomLetter();
            }
        }
    }

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    function start() {
        if (rafId || motionQuery.matches) return;
        rafId = requestAnimationFrame(step);
    }
    function stop() {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = null;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    resize();
    document.body.prepend(canvas);
    window.addEventListener('resize', () => {
        resize();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    });
    if (motionQuery.addEventListener) {
        motionQuery.addEventListener('change', e => (e.matches ? stop() : start()));
    }
    start();
}

initLetterRain();

// ==================== ACTION BINDINGS (replaces inline onclick handlers) ====================
// Inline event handlers are blocked by the Content Security Policy
// (script-src-attr 'none'), so buttons declare data-action and are bound here.
const clickActions = {
    startGame,
    startnext,
    restart,
    mainmenus,
    showleaderboard,
    closetab,
    findmatch,
    dcmatch,
    changedata,
    showlogin,
    showregister,
    logout: forceLogout,
};

document.querySelectorAll('[data-action]').forEach(el => {
    const action = clickActions[el.dataset.action];
    if (action) {
        el.addEventListener('click', e => {
            e.preventDefault();
            action();
        });
    }
});

// ==================== KEYBOARD NAVIGATION ====================
// Arrow keys move between the main menu buttons (Enter/Space activate
// natively). Logout (top-right, outside the column) is Tab-reachable.
const menuNavButtons = [...document.querySelectorAll('.buttoncase .buttons')]
    .filter(b => b.dataset.action !== 'logout');
document.querySelector('.buttoncase')?.addEventListener('keydown', e => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return;
    const idx = menuNavButtons.indexOf(document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    const dir = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1;
    menuNavButtons[(idx + dir + menuNavButtons.length) % menuNavButtons.length].focus();
});

// Leave-match confirmation (Escape during a multiplayer match).
let lastFocusedBeforeLeave = null;
function openLeaveConfirm() {
    const dialog = document.getElementById('leaveConfirm');
    if (!dialog || !dialog.hidden) return;
    lastFocusedBeforeLeave = document.activeElement;
    dialog.hidden = false;
    document.getElementById('leaveStay')?.focus({ preventScroll: true });
}
function closeLeaveConfirm() {
    const dialog = document.getElementById('leaveConfirm');
    if (!dialog || dialog.hidden) return;
    dialog.hidden = true;
    if (lastFocusedBeforeLeave && document.contains(lastFocusedBeforeLeave)) {
        lastFocusedBeforeLeave.focus({ preventScroll: true });
    }
    lastFocusedBeforeLeave = null;
}
document.getElementById('leaveStay')?.addEventListener('click', closeLeaveConfirm);
document.getElementById('leaveYes')?.addEventListener('click', () => {
    closeLeaveConfirm();
    mainmenus(); // emits leave_game when isMultiplayer
});

// Escape: close dialog > click Go Back (finding match) > confirm-leave (in match).
document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const dialog = document.getElementById('leaveConfirm');
    if (dialog && !dialog.hidden) {
        closeLeaveConfirm();
        return;
    }
    const goback = document.getElementById('goback');
    if (goback && getComputedStyle(goback).display !== 'none' && goback.offsetParent !== null) {
        goback.click();
        return;
    }
    if (isMultiplayer && multiplayerGameId) openLeaveConfirm();
});

// ==================== EXPOSE FUNCTIONS TO HTML ====================

window.startGame = startGame;
window.startnext = startnext;
window.restart = restart;
window.mainmenus = mainmenus;
window.showleaderboard = showleaderboard;
window.closetab = closetab;
window.findmatch = findmatch;
window.dcmatch = dcmatch;
window.changedata = changedata;
window.showlogin = showlogin;
window.showregister = showregister;
window.logout = forceLogout;
window.forceLogout = forceLogout;