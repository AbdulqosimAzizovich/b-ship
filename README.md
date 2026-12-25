# Battleship: Tactical Naval Warfare

A browser strategy game for one player against the computer, two players sharing a device, or two players on separate computers.

- Ten ships on each side, in two fleets: ships of 1 to 4 cells, or ships of 2 to 5 cells
- Online matches through a link or a five-character room code, with the server included
- Three AI levels, from random fire to probability-based targeting
- Private two-player mode on one device, with a cover screen between turns
- Drag, tap or keyboard ship placement on a 10x10 sea chart
- A warship riding out a storm on the menu: lightning, heavy rain and breaking waves, a short calm with sun between the clouds, then the storm again
- Wind, rain, thunder, sea and music synthesised in the browser and driven by the same weather, with separate volume controls
- Layouts for desktop, laptop, tablet and phone

## Install and run

Requires Node.js 22.12 or later on the 22 line, or Node.js 24.

```bash
git clone https://github.com/AbdulqosimAzizovich/b-ship.git
cd b-ship
npm install
npm run online
```

This builds the game and starts its server, which prints the addresses:

```
BATTLESHIP is running.

  On this computer:    http://localhost:3000
  On the same network: http://192.168.1.20:3000
```

All three modes work at both addresses. Players on other computers need only a browser.

## Play online

### On the same network

1. Run `npm run online` on one computer and leave it running during the match.
2. In the game choose **Online Multiplayer**, pick a fleet and select **Open the room**.
3. Send the link to your opponent, or tell them the room code. The link opens the game with the code already filled in. A code on its own goes into **Join a room**, at the second address above.

If the other computer cannot open the address, check that both are on the same network, and that the firewall of the first computer allows Node.js. Windows asks about this the first time.

### Over the internet

The server has to be reachable from outside your network. There are two ways:

- **A tunnel**, for an occasional match. Keep `npm run online` running and start a tunnel in a second terminal, for example `cloudflared tunnel --url http://localhost:3000`. It prints a public `https` address. Both players open that address, so the invitation link contains it too. Anyone who knows the address can open the game while the tunnel runs.
- **A Node.js host**, for a permanent address. Any service that runs Node.js and allows WebSockets will do. Build with `npm ci && npm run build` and start with `npm start`. The server listens on the port in the `PORT` variable, or on 3000.

Rooms live in the memory of one server process. A restart ends running matches, and several processes behind one address would not know each other's rooms.

Hosting only the `dist/` folder as a static site is enough for the other two modes, but not for online matches.

## Commands

| Command | Purpose |
|---|---|
| `npm run online` | Build, then start the game server |
| `npm start` | Start the server with the last build |
| `npm run dev` | Development server for this computer, normally http://localhost:5173. Online play works in two tabs |
| `npm test` | Engine, AI, game-flow, server, weather, sea and sound tests |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Type check, then build the game into `dist/` and the server into `dist-server/` |

## Controls

| Action | Mouse or touch | Keyboard |
|---|---|---|
| Place a ship | Drag it, or select it and pick a cell | Arrow keys, then Enter |
| Rotate | Rotate button, or press a selected ship again | R, also while dragging |
| Return a ship to port | Drag it off the chart | Delete |
| Fire | Pick a cell | Arrow keys, then Enter |

**Confirm each shot** (Settings) separates selecting a cell from firing. It is on by default on touch screens.

## The storm

One cycle lasts 96 seconds, with the calm from second 58 to 78. Victory shows the calm; defeat shows a burning ship in the gale. The scene rests while the boards are on screen.

- **Slow graphics**: the working picture shrinks in steps until frames keep up. If that is not enough, the scene becomes a still picture.
- **Reduced effects** (Settings): one still picture of the calm, no lightning flashes.
- **No suitable graphics chip**: a plain sea and sky take its place.
- **Sound**: starts with the first click or key press, as browsers require.

## Stack

React 19, TypeScript, Vite, Tailwind CSS 4, Framer Motion, Zustand, Three.js with React Three Fiber, Lucide icons and Vitest. The server is plain Node.js with the `ws` WebSocket library.

## More

- [PROJECT_ARCHITECTURE.md](PROJECT_ARCHITECTURE.md): structure, engine, online play, data flow
- [GAME_RULES.md](GAME_RULES.md): rules and AI behaviour

## Known limitation

React Three Fiber still uses `THREE.Clock`, which current Three.js marks as deprecated, so the console shows one warning when the 3D scene loads. It has no effect on the game.
