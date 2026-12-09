# Neon Snake

A browser-based 3D Snake game built with Three.js. It includes a polished single-player mode, local/online multiplayer, unlockable skins, daily challenges, and optional account persistence backed by MongoDB.

## Features

- 3D neon snake gameplay rendered in the browser
- Difficulty, map, skin, camera, and settings menus
- Power-ups, combo scoring, missions, trophies, and daily challenges
- Local and online multiplayer rooms (room-code based)
- Account system for saving progress, stats, and leaderboard/tournament data
- Optional MongoDB persistence for users, sessions, and daily tournament scores
- `classic.html` provides a simpler standalone neon version

## Requirements

- Node.js 18+ (recommended)
- npm
- MongoDB (optional, required for accounts/progress/tournament persistence)

## Run locally

```bash
npm install
npm start
```

Then open:

```text
http://localhost:8080
```

The server also prints/shares a local-network URL pattern you can use from other devices on the same Wi-Fi: `http://<your-pc-ip>:8080`.

## Controls

- Arrow keys / WASD / swipe: move
- Space: pause
- R: restart
- 1 / 2 / 3: difficulty
- T: theme
- G: map
- Y: skin
- O: trophies
- Esc: close menus
- F: fullscreen
- M: mute
- N: music
- K: shake toggle
- L: flash toggle

Touch devices also get an on-screen directional pad.

## Online play

1. Start the server with `node server.js`.
2. Have everyone on the same network open the server URL.
3. Create or join a room using the room code shown in the Multiplayer menu.

The server handles room creation/joining over WebSockets and supports 2-player online matches.

## Accounts and saved progress

When MongoDB is available, the server stores:

- User accounts (name/password hash)
- Sessions
- Saved game progress/state
- Stats, skins, trophies/prize data
- Daily tournament entries

If MongoDB is not connected, the game can still be served, but account/tournament API routes that need the database will return an unavailable error.

## Configuration

Environment variables:

- `PORT` - HTTP server port (default: `8080`)
- `MONGO_URL` - MongoDB connection string (default: `mongodb://127.0.0.1:27017`)
- `MONGO_DB` - database name (default: `neonsnake`)

Example:

```bash
set PORT=3000
set MONGO_URL=mongodb://127.0.0.1:27017
set MONGO_DB=neonsnake
node server.js
```

On PowerShell use `$env:PORT="3000"` style if you prefer session variables.

## Project files

- `index.html` - main game client (UI, gameplay, rendering, menus)
- `server.js` - static file server, WebSocket multiplayer rooms, MongoDB-backed API
- `classic.html` - simpler classic/neon version
- `package.json` - package metadata and start script

## Notes

- This project currently has no automated test script configured (`npm test` is a placeholder).
- Game assets/audio are loaded from external CDNs in the HTML client.
