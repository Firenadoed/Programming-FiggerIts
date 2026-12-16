# Programming FiggerIts

A developer-themed word puzzle game for the web. Solve programming clues and hint words to fill in numbered letter tiles and reveal a hidden programming fact — solo across 10 levels, or race an opponent in real-time multiplayer.

## How to play

- **Solo (10 levels):** Each level shows a hidden programming phrase as numbered tiles, plus definition hints. Guess the hint words (or the phrase directly) — every correct letter fills all matching tiles, including in the main phrase. Wrong guesses cost hearts; you have **5 hearts** for the whole run. Difficulty rises by level: easy (1–3), medium (4–6), hard (7–10).
- **Multiplayer:** Queue into matchmaking and race another player to reveal the same phrase first. The winner gains +25 MMR (and extends their win streak); the loser loses 25 MMR.
- **Global chat & leaderboard:** Chat with other players from the main menu, and check the all-time leaderboard ranked by MMR or best completion time.

## Tech stack

| Layer    | Technology                                    |
| -------- | --------------------------------------------- |
| Frontend | Vanilla HTML/CSS/JavaScript, Socket.IO client |
| Backend  | Node.js, Express, Socket.IO                   |
| Database | MongoDB via Mongoose                          |
| Auth     | bcrypt password hashing, JSON Web Tokens      |
| Extras   | Datamuse API word definitions (with offline fallback hints) |

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 18 or newer
- A MongoDB database (e.g. a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster) — or a local `mongod`

### Setup

```bash
git clone https://github.com/Firenadoed/Programming-FiggerIts-Copy.git
cd Programming-FiggerIts-Copy
npm install
```

Create your environment file and fill in real values:

```bash
cp .env.example .env        # Windows: copy .env.example .env
```

```env
PORT=5000
JWT_SECRET=<a-long-random-string>
MONGODB_URI=mongodb+srv://user:password@cluster.mongodb.net/dbname
# CLIENT_ORIGIN=http://localhost:5000   # optional, Socket.IO CORS
```

> The server exits immediately on startup if `JWT_SECRET` or `MONGODB_URI` is missing.

### Run

```bash
npm start        # production: node src/server.js
npm run dev      # development: nodemon src/server.js (auto-restart)
```

Then open <http://localhost:5000>, register an account, and play.

## Project structure

```
.
├── public/            # Static frontend (served by Express)
│   ├── index.html
│   ├── index.js       # Game client, auth, socket handling
│   ├── style.css
│   ├── images/        # UI graphics and animations
│   └── sounds/        # Music and sound effects
├── src/
│   ├── server.js      # Entry point: wires app, middleware, DB, sockets
│   ├── config.js      # Environment config (PORT, JWT_SECRET, MONGODB_URI)
│   ├── routes.js      # HTTP routes (auth, game, leaderboard, hints, chat)
│   ├── socket.js      # Socket.IO: chat, matchmaking, multiplayer guesses
│   ├── models.js      # Mongoose schemas (User, GameSession, Message)
│   ├── gameLogic.js   # Pure game helpers (letter maps, difficulty, timing)
│   ├── hints.js       # Datamuse hint loading/caching + fallback hints
│   ├── phrases.js     # Built-in phrase list with explanations
│   ├── cleanup.js     # Periodic cleanup of old messages/sessions
│   ├── auth.js        # JWT verification middleware
│   └── logger.js      # Small structured logger
├── test/              # node:test suites (unit + route integration, no DB needed)
├── .env.example       # Environment template (copy to .env)
└── package.json
```

## Development

```bash
npm test       # unit tests (game logic) + route integration tests
npm run lint   # ESLint over src/, public/index.js, and test/
```

CI (`.github/workflows/ci.yml`) runs lint and tests on every push and pull request.

## API overview

Authentication uses an httpOnly cookie set by `POST /login` (the browser never handles the token directly). Non-browser clients can alternatively send `Authorization: Bearer <token>` using the token returned in the login response body.

| Method | Route                 | Description                                          |
| ------ | --------------------- | ---------------------------------------------------- |
| POST   | `/register`           | Create an account                                    |
| POST   | `/login`              | Log in; sets httpOnly auth cookie (24h JWT)          |
| POST   | `/logout`             | Clear the auth cookie                                |
| GET    | `/api/auth/validate`  | Validate the current token                           |
| POST   | `/api/game/start`     | Start a solo run (level 1)                           |
| POST   | `/api/game/guess`     | Submit a letter; server returns positions/hearts     |
| POST   | `/api/game/complete`  | Advance after solving a level (verified server-side) |
| POST   | `/api/game/restart`   | Discard the current session                          |
| POST   | `/api/hints`          | Hints for the current session's phrase               |
| GET    | `/api/leaderboard`    | Top players by MMR                                   |
| GET    | `/api/messages`       | Recent global-chat messages (auth required)          |

Socket.IO events: client → `new message`, `addmatch`, `dcmatch`, `multiplayer_guess`; server → `load messages`, `new message`, `match found`, `guess_result`, `winner`, `loser`, `opponent_disconnected`, `match_timeout`, `matchmaking_timeout`.

## Notes

- **Server-authoritative gameplay:** the answer phrase and hint words are never sent to the browser — only tile numbers and hint lengths. All letter checking, heart/score tracking, and level-completion verification happen on the server.
- Messages older than 1 hour and idle game sessions are cleaned up automatically. Chat is throttled per socket connection, matchmaking entries expire after 60s, and stalled multiplayer games time out after 120s without a guess.
- Hint definitions are fetched from the [Datamuse API](https://www.datamuse.com/api/) at startup (8s timeout); built-in fallback hints are active immediately, so early games always have hints, and are replaced once the API responds.
- Matchmaking state is held in memory, so multiplayer currently assumes a single server instance.
- Menu hero robot (`public/images/hero-robot.png`) is derived from the CC0 "Green Robot" sprite by GrafxKid via OpenGameArt — background removed and upscaled; no other assets are used under non-free terms.
- Puzzle phrases beyond the built-in set in `src/phrases.js` are drawn from Wikipedia article introductions (CC BY-SA 4.0, credited on the reveal screens as "Source: Wikipedia"); see `src/phraseSource.js` for the seed terms and cleaning/filtering rules.

## License

ISC
