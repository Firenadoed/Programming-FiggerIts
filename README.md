<p align="center">
  <img src="public/images/logo.png?v=2" alt="Figgerits — Guess the word" width="460">
</p>

<h1 align="center">Figgerits</h1>

<p align="center">
  <strong>A developer-themed word-guessing game for the web.</strong><br>
  Crack programming phrases tile by tile — solo across 10 levels, or race a friend in real-time multiplayer.
</p>

<p align="center">
  <a href="https://game-wsn3.onrender.com/"><strong>▶ Play live</strong></a> ·
  <a href="https://github.com/Firenadoed/Programming-FiggerIts-Copy/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Firenadoed/Programming-FiggerIts-Copy/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  ·
  <a href="#license">ISC License</a>
</p>

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/menu.png" alt="Main menu with chat dock and letter rain"><br><sub>Main menu</sub></td>
    <td align="center"><img src="docs/screenshots/game.png" alt="Gameplay: HUD, puzzle board and hint deck"><br><sub>Gameplay</sub></td>
    <td align="center"><img src="docs/screenshots/leaderboard.png" alt="Leaderboard rankings"><br><sub>Leaderboard</sub></td>
  </tr>
</table>

## How to play

You are given a hidden programming phrase as numbered letter tiles, plus a deck of definition hints. Every hint word shares its tile numbers with the phrase, so solving a hint fills in matching letters everywhere.

- **Finish the phrase** to clear the level — each correct letter is validated for the exact tile you played it on, and wrong guesses cost a heart (5 hearts per run, no refills between levels)
- **10 levels, rising difficulty** — easy (1–3), medium (4–6), hard (7–10). Phrases are drawn without repetition within a run (shuffle-bag)
- **Multiplayer races** — queue up and race another player to reveal the same phrase first. Win: +25 MMR and a longer streak. Lose: −25 MMR
- **Global chat & leaderboard** — hang out in the docked chat, then chase the all-time board by MMR or best completion time
- **Keyboard friendly** — Tab/arrows + Enter everywhere, arrow keys move between tiles, `Esc` triggers Go Back (and opens a leave confirmation mid-match)

## Features

- **Server-authoritative gameplay** — the answer phrase and hint words are never sent to the browser; guesses are validated per tile on the server, hearts/score/level progression are server-owned, and level completion is verified before advancing (no console/curl cheating, no leaderboard farming)
- **104 phrases** — 39 hand-written plus 65 generated from Wikipedia introductions (CC BY-SA, credited on reveal), fetched and cleaned at startup with timeouts and built-in fallback
- **~440 hint words** — a curated programming vocabulary whose definitions are upgraded from exact-word Datamuse lookups at startup; the 10 hints served per level are a randomized greedy set-cover guaranteeing every distinct phrase letter is reachable through hints
- **Real-time multiplayer** — Socket.IO matchmaking + races with per-tile validation, win/lose MMR & streaks, leave/disconnect notifications, matchmaking/stale-match timeouts
- **Reload recovery** — an in-progress solo run survives a page refresh (session resumed from the server, solved tiles and timer restored)
- **Accounts & security** — bcrypt password hashing (10+ char policy, timing-safe login), httpOnly-cookie JWT sessions (Bearer fallback for API clients), rate limiting, per-socket chat throttling, CSP via Helmet with no inline handlers
- **Atmosphere & accessibility** — white A–Z letter rain behind the UI (disabled under `prefers-reduced-motion`), tile state classes instead of inline styles, `aria-live` game announcements, visible focus rings, designed at 360px as well as desktop
- **Tested** — 35 automated tests (game-logic units, HTTP integration, socket integration incl. a full multiplayer match) plus ESLint in CI on every push

## Tech stack

| Layer        | Technology                                                              |
| ------------ | ----------------------------------------------------------------------- |
| Frontend     | Vanilla HTML/CSS/JavaScript, Socket.IO client, Fredoka + Press Start 2P |
| Backend      | Node.js, Express, Socket.IO                                             |
| Database     | MongoDB via Mongoose                                                    |
| Auth         | bcrypt, JWT in httpOnly cookies                                         |
| Content APIs | Wikipedia (phrases), Datamuse (hint definitions) — startup fetch, cached, with offline fallbacks |
| Quality      | ESLint, `node:test` suites, GitHub Actions CI                           |

## Architecture

```mermaid
flowchart LR
    Client["Browser client<br/>HTML/CSS/JS + Socket.IO"] -->|"REST: auth, guesses, resume"| API["Express API<br/>src/routes.js"]
    Client -->|"WebSocket: chat, matchmaking, races"| SIO["Socket.IO<br/>src/socket.js"]
    API --> DB[("MongoDB<br/>users · sessions · messages")]
    SIO --> DB
    API -.->|"startup preload"| Wiki["Wikipedia API<br/>phrase introductions"]
    API -.->|"startup preload"| DM["Datamuse API<br/>hint definitions"]
```

Layout and rules live in one place each: tokens/components in `public/style.css` (`:root` design tokens + a MENU v7 layer), pure game rules in `src/gameLogic.js`, HTTP in `src/routes.js`, realtime in `src/socket.js`.

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) 18 or newer
- MongoDB — a free [Atlas](https://www.mongodb.com/atlas) cluster or a local `mongod`

### Setup

```bash
git clone https://github.com/Firenadoed/Programming-FiggerIts-Copy.git
cd Programming-FiggerIts-Copy
npm install
cp .env.example .env        # Windows: copy .env.example .env
```

| Variable         | Required | Description                                                                 |
| ---------------- | -------- | --------------------------------------------------------------------------- |
| `PORT`           | No       | Port to listen on (default `5000`)                                          |
| `JWT_SECRET`     | **Yes**  | Signing secret — use a long random string                                   |
| `MONGODB_URI`    | **Yes**  | MongoDB connection string                                                   |
| `CLIENT_ORIGIN`  | No       | Socket.IO CORS origin (defaults to `localhost:PORT`)                        |
| `TRUST_PROXY`    | No       | Set to `1` only behind a trusted proxy (Render/Railway) for correct rate-limit IPs |
| `NODE_ENV`       | No       | `production` enables Secure cookies                                         |
| `DATAMUSE_BASE_URL` | No    | Override the Datamuse API base URL (default `https://api.datamuse.com`)     |
| `WIKIPEDIA_API_URL` | No    | Override the Wikipedia Action API endpoint (default `https://en.wikipedia.org/w/api.php`) |

> The server exits immediately on startup if `JWT_SECRET` or `MONGODB_URI` is missing.

### Run

```bash
npm start        # production: node src/server.js
npm run dev      # development: nodemon src/server.js (auto-restart)
```

Then open <http://localhost:5000>, register an account, and play.

### Scripts

| Script          | Description                                                     |
| --------------- | --------------------------------------------------------------- |
| `npm start`     | Start the production server                                     |
| `npm run dev`   | Start with nodemon (auto-restart on changes)                    |
| `npm test`      | Run all test suites (unit + HTTP/socket integration, no DB)     |
| `npm run lint`  | ESLint over `src/`, `public/index.js`, and `test/`             |

## Project structure

```
.
├── public/             # Static frontend served by Express
│   ├── index.html      # Menu, chat, game, and leaderboard markup
│   ├── index.js        # Game client: auth, tiles, hints, socket, rain
│   ├── style.css       # Design tokens + component/layout layers
│   ├── images/         # Logo, game art, icons
│   └── sounds/         # Music and sound effects
├── src/
│   ├── server.js       # Entry point: wires app, middleware, DB, sockets
│   ├── config.js       # Environment config (fail-fast on missing vars)
│   ├── routes.js       # HTTP routes (auth, game, resume, leaderboard, hints)
│   ├── socket.js       # Chat, matchmaking, multiplayer races, timeouts
│   ├── models.js       # Mongoose schemas (User, GameSession, Message)
│   ├── gameLogic.js    # Pure helpers (letter maps, difficulty, timing)
│   ├── phrases.js      # Built-in phrase list with explanations
│   ├── phraseSource.js # Wikipedia phrase fetch/clean/cache pipeline
│   ├── hints.js        # Curated hint vocabulary + Datamuse upgrades
│   ├── cleanup.js      # Periodic cleanup of old messages/sessions
│   ├── auth.js         # JWT verification (cookie + Bearer fallback)
│   └── logger.js       # Structured logger
├── test/               # node:test unit + integration suites
├── docs/screenshots/   # README imagery
├── .env.example        # Environment template (copy to .env)
└── package.json
```

## API overview

Authentication uses an httpOnly cookie set by `POST /login` (the browser never handles the token directly). Non-browser clients can alternatively send `Authorization: Bearer <token>` using the token returned in the login response body.

| Method | Route                     | Description                                          |
| ------ | ------------------------- | ---------------------------------------------------- |
| POST   | `/register`               | Create an account                                    |
| POST   | `/login`                  | Log in; sets httpOnly auth cookie (24h JWT)          |
| POST   | `/logout`                 | Clear the auth cookie                                |
| GET    | `/api/auth/validate`      | Validate the current token                           |
| POST   | `/api/game/start`         | Start a solo run (level 1)                           |
| GET    | `/api/game/session/:id`   | Resume state for a saved solo session (reload recovery) |
| POST   | `/api/game/guess`         | Submit a letter for a tile; server returns positions/hearts |
| POST   | `/api/game/complete`      | Advance after solving a level (verified server-side) |
| POST   | `/api/game/restart`       | Discard the current session                          |
| POST   | `/api/hints`              | Hints for the current session's phrase               |
| GET    | `/api/leaderboard`        | Top players by MMR                                   |
| GET    | `/api/messages`           | Recent global-chat messages (auth required)          |

Socket.IO events: client → `new message`, `addmatch`, `dcmatch`, `leave_game`, `multiplayer_guess`; server → `load messages`, `new message`, `match found`, `guess_result`, `winner`, `loser`, `opponent_disconnected`, `match_timeout`, `matchmaking_timeout`.

## Notes & limitations

- **Anti-cheat by construction:** phrases and hint words never reach the browser (only tile numbers and hint lengths), guesses are checked against the specific tile, and completion is verified server-side — the leaderboard can't be farmed with curl
- **Matchmaking is single-instance:** queue and active games live in memory, so multiplayer assumes one server process (a Redis adapter would be the scaling path)
- **Chat is ephemeral:** messages are stored in MongoDB and the last 50 load on connect, but a cleanup job deletes messages older than 1 hour
- **Progress model:** MMR/best-time are recorded on full 10-level completion (and multiplayer wins); abandoning a run deliberately records nothing, though accidental reloads resume via the saved session

## Credits

- Phrases sourced from [Wikipedia](https://www.wikipedia.org) introductions under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (credited in-game as "Source: Wikipedia")
- Hint definitions via the [Datamuse API](https://www.datamuse.com/api/) (WordNet-derived), with a curated built-in fallback vocabulary
- Menu hero robot (`public/images/hero-robot.png`, currently hidden) derived from the CC0 "Green Robot" sprite by GrafxKid via OpenGameArt — background removed and upscaled

## License

ISC — see `package.json`. Third-party content remains under its own licenses above.
