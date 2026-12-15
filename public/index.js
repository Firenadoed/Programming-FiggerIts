// ==================== CONFIGURATION ====================

const API_URL = window.location.origin;
let authToken = null;
let loggedUser = null;
let gameSessionId = null;
let currentLevel = 1;
let currentHearts = 5;
let guessedLetters = [];
let currentPhraseLength = 0;
let currentSpaces = [];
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
const successcont = document.querySelector('.success');
const SuccessPhrase = document.querySelector('.SuccessPhrase');
const explanationbox = document.querySelector('.explanationbox');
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

var hintword = [];
var usedHintWords = [];
var positionNumbers = []; // per-position tile numbers from the server; the phrase itself is never sent to the client
var hintsLoaded = false;
var currentHints = [];
var pendingGuessInput = null; // multiplayer input awaiting a guess_result

// Server-authoritative guessing: the server checks the letter and owns hearts/score.
async function submitGuess(letter) {
    if (isMultiplayer) {
        if (socket) socket.emit('multiplayer_guess', { gameId: multiplayerGameId, letter });
        return null; // resolved asynchronously by the guess_result handler
    }
    try {
        const token = localStorage.getItem('authToken');
        const response = await fetch('/api/game/guess', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ sessionId: gameSessionId, letter })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Guess failed');
        return data;
    } catch (error) {
        console.error('Guess error:', error);
        return null;
    }
}

function focusNextInput(fromInput, selector) {
    const allInputs = document.querySelectorAll(selector);
    for (let i = 0; i < allInputs.length; i++) {
        if (allInputs[i] === fromInput && i < allInputs.length - 1) {
            const next = allInputs[i + 1];
            if (next && !next.disabled && !next.value) {
                next.focus();
                break;
            }
        }
    }
}

// ==================== FILL FUNCTIONS ====================

function fillAllBoxesWithNumber(number, letter) {
    console.log('🔍 Filling all boxes with number:', number, 'letter:', letter);
    
    const mainInputs = document.querySelectorAll('.main-input');
    mainInputs.forEach(input => {
        if (input.dataset.number === number && !input.disabled) {
            input.value = letter;
            input.style.backgroundColor = '#3a9a46';
            input.style.borderColor = '#4CAF50';
            input.disabled = true;
        }
    });
    
    const hintInputs = document.querySelectorAll('.hint-input');
    hintInputs.forEach(input => {
        if (input.dataset.number === number && !input.disabled) {
            input.value = letter;
            input.style.backgroundColor = '#3a9a46';
            input.style.borderColor = '#4CAF50';
            input.disabled = true;
        }
    });
    
    checkPhraseCompleteFromHints();
}

function clearAllBoxesWithNumber(number) {
    const mainInputs = document.querySelectorAll('.main-input');
    mainInputs.forEach(input => {
        if (input.dataset.number === number) {
            input.value = '';
            input.disabled = false;
            input.style.backgroundColor = 'rgba(255,255,255,0.1)';
            input.style.borderColor = '#666';
        }
    });
    
    const hintInputs = document.querySelectorAll('.hint-input');
    hintInputs.forEach(input => {
        if (input.dataset.number === number) {
            input.value = '';
            input.disabled = false;
            input.style.backgroundColor = 'rgba(255,255,255,0.05)';
            input.style.borderColor = '#666';
        }
    });
}

// ==================== HIGHLIGHT FUNCTIONS ====================

function highlightMatchingBoxes(number) {
    const mainInputs = document.querySelectorAll('.main-input');
    mainInputs.forEach(input => {
        if (input.dataset.number === number) {
            input.style.borderColor = '#4CAF50';
            input.style.boxShadow = '0 0 15px rgba(76, 175, 80, 0.5)';
            input.style.backgroundColor = 'rgba(76, 175, 80, 0.2)';
        }
    });
    
    const hintInputs = document.querySelectorAll('.hint-input');
    hintInputs.forEach(input => {
        if (input.dataset.number === number) {
            input.style.borderColor = '#4CAF50';
            input.style.boxShadow = '0 0 15px rgba(76, 175, 80, 0.5)';
            input.style.backgroundColor = 'rgba(76, 175, 80, 0.2)';
        }
    });
}

function clearHighlights() {
    const mainInputs = document.querySelectorAll('.main-input');
    mainInputs.forEach(input => {
        if (!input.disabled) {
            input.style.borderColor = '#666';
            input.style.boxShadow = 'none';
            input.style.backgroundColor = 'rgba(255,255,255,0.1)';
        } else {
            input.style.borderColor = '#4CAF50';
            input.style.boxShadow = 'none';
            input.style.backgroundColor = '#3a9a46';
        }
    });
    
    const hintInputs = document.querySelectorAll('.hint-input');
    hintInputs.forEach(input => {
        if (!input.disabled) {
            input.style.borderColor = '#666';
            input.style.boxShadow = 'none';
            input.style.backgroundColor = 'rgba(255,255,255,0.05)';
        } else {
            input.style.borderColor = '#4CAF50';
            input.style.boxShadow = 'none';
            input.style.backgroundColor = '#3a9a46';
        }
    });
}

// ==================== CREATE MAIN PHRASE BOXES ====================

function createBoxes() {
    let letterindex = 0;
    const containerofinputs = document.createElement('div');
    containerofinputs.classList.add('containerofinputs');
    containerofinputs.style.cssText = `
        display: flex;
        justify-content: center;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px;
        padding: 10px;
    `;

    containerofinputs.addEventListener('click', function(e) {
        if (e.target === this) clearHighlights();
    });

    for (let i = 0; i < positionNumbers.length; i++) {
        if (!positionNumbers[i]) {
            const spaceDiv = document.createElement('div');
            spaceDiv.style.cssText = `width: 20px; height: 55px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end;`;
            const spaceInput = document.createElement('input');
            spaceInput.type = "text";
            spaceInput.maxLength = 1;
            spaceInput.disabled = true;
            spaceInput.value = ' ';
            spaceInput.style.cssText = `width: 100%; height: 40px; border: none; background: transparent; color: white; font-size: 20px; text-align: center;`;
            spaceDiv.appendChild(spaceInput);
            containerofinputs.appendChild(spaceDiv);
        } else {
            const tileNumber = positionNumbers[i];

            const inputcont = document.createElement('div');
            inputcont.style.cssText = `display: flex; flex-direction: column; align-items: center; gap: 2px; width: 45px; cursor: pointer;`;

            const input = document.createElement('input');
            input.type = "text";
            input.maxLength = 1;
            input.id = 'letter' + letterindex;
            input.dataset.position = i;
            input.dataset.number = tileNumber;
            input.className = 'main-input';
            input.style.cssText = `
                text-transform: uppercase;
                display: block;
                width: 40px;
                height: 40px;
                text-align: center;
                font-size: 22px;
                font-weight: bold;
                background: rgba(255,255,255,0.1);
                color: white;
                border: 2px solid #666;
                border-radius: 4px;
                transition: all 0.3s ease;
                caret-color: white;
                cursor: pointer;
            `;
            input.autocomplete = "off";
            
            input.addEventListener('click', function(e) {
                const number = this.dataset.number;
                clearHighlights();
                highlightMatchingBoxes(number);
                e.stopPropagation();
            });
            
            input.addEventListener('input', async function(e) {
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
                    socket.emit('multiplayer_guess', { gameId: multiplayerGameId, letter: value });
                    return; // guess_result handler completes this
                }

                const result = await submitGuess(value);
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
                    focusNextInput(input, '.main-input');
                } else {
                    wrongSound();
                    input.style.borderColor = 'red';
                    input.style.backgroundColor = 'rgba(255,0,0,0.3)';
                    setTimeout(() => {
                        input.style.borderColor = '#666';
                        input.style.backgroundColor = 'rgba(255,255,255,0.1)';
                        input.value = '';
                        if (!result.gameOver) input.disabled = false;
                    }, 300);
                    if (result.gameOver) showGameOver(result.phrase || '', result.explanation || '');
                }
            });
            
            input.addEventListener('keydown', function(e) {
                if (e.key === 'Backspace' && !this.value) {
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
            number.style.cssText = `font-size: 14px; color: #4CAF50; font-weight: bold; text-align: center; height: 20px; line-height: 20px; font-family: monospace;`;
            number.textContent = tileNumber;
            inputcont.appendChild(number);

            containerofinputs.appendChild(inputcont);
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
        hintcont.innerHTML = '<p style="color: white; text-align: center; padding: 20px;">No hints available</p>';
        return;
    }

    const data = { hints: currentHints };
    hintword = currentHints;
    
    const title = document.createElement('h3');
    title.textContent = '💡 Solve the Hints';
    title.style.cssText = `color: #4CAF50; text-align: center; font-size: 20px; margin-bottom: 15px; font-family: Arial, sans-serif;`;
    hintcont.appendChild(title);
    
    data.hints.forEach((hint) => {
        // Server sends wordLength + per-letter tile numbers, never the word itself.
        const wordLength = hint.wordLength || (hint.word ? hint.word.length : 0);
        const letterNumbers = hint.letterNumbers || [];
        const explanation = hint.explanation;
        
        const wordContainer = document.createElement('div');
        wordContainer.className = 'hintwords';
        wordContainer.style.cssText = `
            border: 1px solid rgba(255,255,255,0.15);
            padding: 12px;
            margin: 10px 0;
            background: rgba(0,0,0,0.4);
            border-radius: 8px;
            color: white;
            cursor: default;
        `;
        hintcont.appendChild(wordContainer);
        
        wordContainer.addEventListener('click', function(e) {
            if (e.target === this || e.target.closest('.hint-explanation') || e.target.closest('.hint-word-display')) {
                clearHighlights();
            }
        });
        
        const explanationSpan = document.createElement('div');
        explanationSpan.className = 'hint-explanation';
        explanationSpan.textContent = `📖 ${explanation}`;
        explanationSpan.style.cssText = `font-size: 16px; color: #ddd; margin-bottom: 8px; font-style: italic;`;
        wordContainer.appendChild(explanationSpan);
        
        const wordDisplay = document.createElement('div');
        wordDisplay.className = 'hint-word-display';
        wordDisplay.style.cssText = `display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: center; padding: 5px 0;`;
        
        for (let i = 0; i < wordLength; i++) {
            const tileNumber = letterNumbers[i] || 0;
            if (!tileNumber) {
                const spaceSpan = document.createElement('span');
                spaceSpan.style.cssText = `width: 15px; height: 30px; display: inline-block;`;
                wordDisplay.appendChild(spaceSpan);
            } else {
                const letterBox = document.createElement('div');
                letterBox.style.cssText = `display: flex; flex-direction: column; align-items: center; gap: 2px; width: 32px; cursor: pointer;`;
                
                const box = document.createElement('input');
                box.type = "text";
                box.maxLength = 1;
                box.value = "";
                box.className = 'hint-input';
                box.autocomplete = "off";
                box.dataset.number = tileNumber;
                box.style.cssText = `
                    width: 32px;
                    height: 32px;
                    text-align: center;
                    font-size: 18px;
                    font-weight: bold;
                    background: rgba(255,255,255,0.05);
                    color: white;
                    border: 2px solid #666;
                    border-radius: 4px;
                    text-transform: uppercase;
                    transition: all 0.3s ease;
                    caret-color: white;
                    cursor: pointer;
                `;
                
                box.addEventListener('click', function(e) {
                    const number = this.dataset.number;
                    clearHighlights();
                    highlightMatchingBoxes(number);
                    e.stopPropagation();
                });
                
                box.addEventListener('input', async function(e) {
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
                        socket.emit('multiplayer_guess', { gameId: multiplayerGameId, letter: value });
                        return;
                    }

                    const result = await submitGuess(value);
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
                        focusNextInput(input, '.hint-input');
                    } else {
                        wrongSound();
                        input.style.borderColor = 'red';
                        input.style.backgroundColor = 'rgba(255,0,0,0.3)';
                        setTimeout(() => {
                            input.style.borderColor = '#666';
                            input.style.backgroundColor = 'rgba(255,255,255,0.05)';
                            input.value = '';
                            if (!result.gameOver) input.disabled = false;
                        }, 300);
                        if (result.gameOver) showGameOver(result.phrase || '', result.explanation || '');
                    }
                });
                
                box.addEventListener('keydown', function(e) {
                    if (e.key === 'Backspace' && !this.value) {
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
                numberSpan.style.cssText = `font-size: 12px; color: #4CAF50; font-weight: bold; text-align: center; font-family: monospace; cursor: pointer;`;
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
        const token = localStorage.getItem('authToken');
        if (!token) {
            alert('Please login again.');
            return;
        }
        
        const response = await fetch('/api/game/complete', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ sessionId: gameSessionId })
        });
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Server error');
        
        if (data.levelComplete) {
            if (data.gameComplete) {
                showGameComplete(data.score, data.timeTaken, data.explanation);
            } else {
                if (data.positionNumbers) positionNumbers = data.positionNumbers;
                if (data.phraseLength) currentPhraseLength = data.phraseLength;
                if (data.spaces) currentSpaces = data.spaces;
                if (data.hints) currentHints = data.hints;
                if (data.nextLevel) currentLevel = data.nextLevel;
                if (data.hearts !== undefined) currentHearts = data.hearts;
                showLevelComplete(data.nextLevel, data.score, data.explanation);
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
    const token = localStorage.getItem('authToken');
    if (!token) {
        console.log('⚠️ No token, skipping socket connection');
        return;
    }
    
    socket = io(window.location.origin, {
        auth: { token: token }
    });
    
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
        const messageElement = document.createElement('li');
        messageElement.textContent = data.user + ': ' + data.message;
        messages.appendChild(messageElement);
        messages.scrollTop = messages.scrollHeight;
    });
    
    socket.on('load messages', (receivedMessages) => {
        const messages = document.getElementById('messages');
        messages.innerHTML = '';
        receivedMessages.forEach((message) => {
            const messageElement = document.createElement('li');
            messageElement.textContent = message.user + ': ' + message.message;
            messages.appendChild(messageElement);
        });
        messages.scrollTop = messages.scrollHeight;
    });
    
    socket.on('match found', (data) => {
        console.log('🎯 Match found! Opponent:', data.opponentname);
        opponentName = data.opponentname;
        multiplayerGameId = data.gameId;
        isMultiplayer = true;
        currentPhraseLength = data.phraseLength;
        currentSpaces = data.spaces;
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
        forceLogout();
    });
    
    socket.on('guess_result', (data) => {
        const pending = pendingGuessInput;
        pendingGuessInput = null;
        if (data.correct) {
            if (data.letter && data.positions) {
                data.positions.forEach(pos => fillLetter(pos, data.letter));
            }
            if (pending && data.letter) {
                pending.value = data.letter;
                pending.disabled = true;
                // Also fill any other boxes sharing this tile number (e.g. hint boxes).
                if (pending.dataset.number) fillAllBoxesWithNumber(pending.dataset.number, data.letter);
                pressSound();
            }
        } else if (pending) {
            pending.disabled = false;
            pending.value = '';
            pending.style.borderColor = 'red';
            pending.style.backgroundColor = 'rgba(255,0,0,0.3)';
            wrongSound();
            setTimeout(() => {
                pending.style.borderColor = '#666';
                pending.style.backgroundColor = 'rgba(255,255,255,0.1)';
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
    } catch (err) {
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
        
        authToken = data.token;
        loggedUser = data.username;
        localStorage.setItem('authToken', authToken);
        localStorage.setItem('username', loggedUser);
        
        console.log('✅ Login successful!');
        showgame();
        initializeSocket();
        bgmusic.play();
    } catch (err) {
        loginErrorDiv.textContent = 'An unexpected error occurred';
        console.error('Login error:', err);
    }
});

function showgame() {
    fullcontainer.style.display = 'none';
    container.style.display = 'flex';
    mainmenu.style.display = 'block';
}

// ==================== GAME FUNCTIONS ====================

async function startGame() {
    try {
        const token = localStorage.getItem('authToken');
        if (!token) {
            alert('Please login first');
            forceLogout();
            return;
        }
        
        const response = await fetch('/api/game/start', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            }
        });
        
        if (response.status === 401) {
            alert('Session expired. Please login again.');
            forceLogout();
            return;
        }
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Failed to start game');
        
        gameSessionId = data.sessionId;
        currentLevel = data.level;
        currentHearts = data.hearts;
        currentPhraseLength = data.phraseLength;
        currentSpaces = data.spaces;
        guessedLetters = [];
        isMultiplayer = false;
        
        if (data.positionNumbers) positionNumbers = data.positionNumbers;
        if (data.hints) currentHints = data.hints;
        
        mainmenu.style.transition = "opacity 1s ease";
        mainmenu.style.opacity = 0;
        setTimeout(() => mainmenu.style.display = "none", 1000);
        
        const gamecontainers = document.querySelector('.gamecontainers');
        gamecontainers.style.display = 'block';
        gamecontainers.style.opacity = 1;
        headtext.innerHTML = 'Level: ' + currentLevel;
        
        createBoxes();
        updateHeartCount(currentHearts);
        createHintsForPhrase();
        startTimer();
        bgmusic.play();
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
        gameover.style.display = 'block';
        gameoversound();
        bgmusic.pause();
    }
}

// ==================== LEVEL / GAME COMPLETE ====================

function showLevelComplete(nextLevel, score, explanation) {
    const successcont = document.querySelector('.success');
    const bodydiags = document.getElementById('bodydiags');
    if (!successcont) return;
    
    successcont.style.display = 'block';
    bodydiags.style.display = 'block';
    const gamecontainers = document.querySelector('.gamecontainers');
    if (gamecontainers) gamecontainers.style.display = 'none';
    currentLevel = nextLevel;
    
    const SuccessPhrase = document.querySelector('.SuccessPhrase');
    const explanationbox = document.querySelector('.explanationbox');
    if (SuccessPhrase) SuccessPhrase.textContent = 'Level ' + (nextLevel - 1) + ' Complete! 🎉';
    if (explanationbox) explanationbox.textContent = (explanation ? explanation + ' ' : '') + 'Score: ' + score + ' | Ready for Level ' + nextLevel;
    successSound();
}

function showGameComplete(score, time, explanation) {
    const successcont = document.querySelector('.success');
    const bodydiags = document.getElementById('bodydiags');
    successcont.style.display = 'block';
    bodydiags.style.display = 'block';
    const gamecontainers = document.querySelector('.gamecontainers');
    if (gamecontainers) gamecontainers.style.display = 'none';
    
    const SuccessPhrase = document.querySelector('.SuccessPhrase');
    const explanationbox = document.querySelector('.explanationbox');
    SuccessPhrase.textContent = '🎉 YOU WIN! 🎉';
    explanationbox.textContent = (explanation ? explanation + ' ' : '') + 'Time: ' + time + ' | Score: ' + score + ' | You completed all 10 levels!';
    stopTimer();
    playCompleteAudio();
}

function showGameOver(phrase, explanation) {
    unclickable2.style.display = "block";
    gameover.style.display = 'block';
    document.querySelector('.gamecontainers').style.display = 'none';
    const gameOverPhrase = document.getElementById('gameOverPhrase');
    if (gameOverPhrase) gameOverPhrase.textContent = 'The phrase was: ' + phrase;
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
        gamecontainers.style.display = 'block';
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
            input.style.backgroundColor = '#3a9a46';
            input.style.borderColor = '#4CAF50';
            input.disabled = true;
        }
    }
}

// ==================== MULTIPLAYER ====================

function startMultiplayerGame() {
    const gamecontainers = document.querySelector('.gamecontainers');
    gamecontainers.style.display = 'block';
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
    winnercont.style.display = 'block';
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
    losercont.style.display = 'block';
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

function startTimer() {
    clearInterval(timerInterval); // avoid stacking intervals on restart
    seconds = 0;
    minutes = 0;
    formattedTime = '00:00';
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

function pressSound() {
    try { const audio = new Audio('sounds/press.wav'); audio.play(); } catch (e) {}
}
function wrongSound() {
    try { const audio = new Audio('sounds/wrong.wav'); audio.play(); } catch (e) {}
}
function successSound() {
    try { const audio = new Audio('sounds/success.wav'); audio.play(); } catch (e) {}
}
function gameoversound() {
    try { 
        const audio = new Audio('sounds/lose.mp3');
        audio.volume = 0.3;
        audio.loop = true;
        audio.play();
    } catch (e) {}
}
function playCompleteAudio() {
    try { const audio = new Audio('sounds/complete.mp3'); audio.play(); } catch (e) {}
}
function buttonclicksound() {
    try { const audio = new Audio('sounds/btnclick.wav'); audio.play(); } catch (e) {}
}

// ==================== UI FUNCTIONS ====================

function mainmenus() {
    stopTimer();
    buttonclicksound();
    if (socket) socket.emit('dcmatch');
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
        mainmenu.style.display = 'block';
        mainmenu.style.opacity = 1;
    }
    if (bodydiags) bodydiags.style.display = 'none';
    updateHeartCount(5);
}

function restart() {
    buttonclicksound();
    mainmenus();
    startGame();
}

function showleaderboard() {
    mainmenu.style.display = 'none';
    bodydiags.style.display = 'block';
    leaderboardcont.style.display = 'block';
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
    top10Divs.forEach(div => { div.textContent = ''; });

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
        timeP.style.marginTop = '-30px';
        timeP.textContent = `Time: ${entry.bestTime || '--:--'} | MMR: ${entry.MMR}`;
        topDiv.appendChild(nameP);
        topDiv.appendChild(timeP);
        displayed++;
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

    localStorage.removeItem('authToken');
    localStorage.removeItem('username');
    authToken = null;
    loggedUser = null;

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

// Alias for backward compatibility
const logout = forceLogout;

// ==================== MUSIC CONTROLS ====================

bgmusic.volume = 0.2;
muteToggle.addEventListener('click', () => {
    if (bgmusic.paused) {
        bgmusic.play();
        muteToggle.style.backgroundColor = 'white';
        muteToggle.style.backgroundImage = 'url(images/unmute.png)';
    } else {
        bgmusic.pause();
        muteToggle.style.backgroundColor = 'white';
        muteToggle.style.backgroundImage = 'url(images/mute.png)';
    }
});

// ==================== CHAT ====================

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
});

// ==================== AUTO-LOGIN CHECK ====================

document.addEventListener('DOMContentLoaded', async function() {
    const token = localStorage.getItem('authToken');
    const username = localStorage.getItem('username');

    if (!token || !username) {
        console.log('ℹ️ No saved credentials found');
        fullcontainer.style.display = 'flex';
        container.style.display = 'none';
        loginform.style.display = 'flex';
        registerform.style.display = 'none';
        mainmenu.style.display = 'none';
        bodydiags.style.display = 'none';
        return;
    }

    try {
        console.log('🔍 Validating token with /api/auth/validate...');
        
        const res = await fetch('/api/auth/validate', {
            headers: { 
                'Authorization': `Bearer ${token}`
            }
        });

        if (!res.ok) {
            throw new Error('Invalid token');
        }

        const data = await res.json();
        authToken = token;
        loggedUser = data.username;

        console.log("✅ Auto-login successful!");
        showgame();
        initializeSocket();
        bgmusic.play();

    } catch (err) {
        console.log("❌ Auto-login failed:", err.message);
        forceLogout();
    }
    
    const buttons = document.querySelectorAll('button:not(#muteToggle)');
    const hoverSound = new Audio('sounds/hoversound.wav');
    buttons.forEach(button => {
        button.addEventListener('mouseover', () => { hoverSound.play(); });
        button.addEventListener('click', buttonclicksound);
    });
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