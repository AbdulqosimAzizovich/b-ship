# Project architecture

## Layers

```
screens, components        React UI
        |
state, online              match flow, connection to the server
        |        \
engine/           fx, audio     pure rules   |   fire-and-forget output

server/   ->  engine, online/protocol      referee for online matches
api/      ->  server                       the same referee as a Vercel Function
weather/  ->  scene, audio                 one clock for picture and sound
```

Dependencies point downwards. `engine/` imports nothing from React, the store, the DOM or Node.js, so the browser and the server run the same rules. `weather/` knows neither the scene nor the audio.

## Folders

| Path | Contents |
|---|---|
| `src/engine` | Rules, AI and statistics as pure functions |
| `src/state` | `gameStore` (match flow), `settingsStore` (saved preferences), `navigation` (URL and Back button) |
| `src/online` | `protocol` (shared with the server), `connection`, `onlineStore`, seats, invitation links |
| `src/screens` | One component per screen; deployment logic is in `screens/deployment/useDeployment.ts` |
| `src/components` | `ui` primitives, `board` parts, `battle` panels, `fleet` pictures, `online` panels |
| `src/weather` | The storm's timeline, lightning strikes, and the clock everything follows |
| `src/scene` | Backdrop and its fallback, `storm` (renderer), `ship` (hull and paint), loaded on demand |
| `src/fx` | Canvas for projectiles and impacts, and the event bus that drives it |
| `src/audio` | Web Audio synthesis: game sounds, storm, thunder, music |
| `src/index.css` | Design tokens and keyframes |
| `server` | `room` (what a room is made of), `rooms` (referee), `store` (memory shared by several servers), `sockets` (WebSocket transport), `static` (the built game), `index` and `vercel` (the two ways to start) |
| `api` | Where Vercel looks for functions. `ws.js` passes on the built `server/vercel.ts` |

## Engine

| Module | Responsibility |
|---|---|
| `types`, `constants`, `coords` | Shared types, ship classes, the two fleets, A1-style coordinates, neighbours |
| `rng` | Seeded random numbers |
| `board` | Board creation and ship cells |
| `placement` | Validation, moving, rotating, random fleets, and whether a fleet is complete |
| `attack` | Which cells are open to fire, hit detection and ship destruction |
| `match` | Turn order (a hit keeps the turn), win condition, and `viewFor` |
| `visibility` | `toPublicView`, the projection of a board an opponent may see, and `closedWaters`, the cells a wreck closes off |
| `stats` | Match statistics derived from public knowledge |
| `ai` | `targetWeights` scores cells, `chooseTarget` picks one |

State is immutable: `fire(match, cell)` returns a new match and the shot. Facts such as "sunk" or "accuracy" are computed from placements and shots, so they cannot drift apart. Every random choice takes an `Rng`, so a seed reproduces a match.

A fleet has several ships of one class, so a ship is identified by its placement and not by its class.

In a `PublicBoardView` a cell is `unknown` exactly as long as it may be attacked. The water around a wreck is `closed`. Boards and AI go by that state, the referee by `isOpen`, and a test keeps the two in step.

### Hidden information

| Type | Content | Who may hold it |
|---|---|---|
| `Match`, `Board` | The full truth | The referee: `gameStore` on one device, `Room` on the server |
| `PublicBoardView` | Shots, results, sunk ships and the list of ships that sail | The opponent, the AI |
| `MatchView` | The own `Board` and the enemy's `PublicBoardView`. Once the match is over, also the winner's fleet | One player's screen |

The AI's functions accept only `PublicBoardView`, and all screens draw a `MatchView`. Tests confirm that different hidden fleets with the same evidence give identical views and identical AI decisions.

In local multiplayer the cover screen replaces the board screen, so the previous player's ships are removed from the page rather than covered.

Online, the server sends each player only `viewFor(match, seat)`. While the match runs, a hidden ship never reaches the opponent's browser, so browser tools cannot reveal it. `winningFleet` is empty until there is a winner. It never holds the fleet of a loser, not even of one who gave up. In the other two modes the match runs in the browser itself. There the guarantee covers the interface and the AI, not somebody who inspects the page's memory.

### Hard AI

For each surviving ship, `densityWeights` goes through every legal position and discards those that cross a miss, a wreck or closed water, or that would touch another hit. Each remaining position adds weight to its open cells. When a ship is burning, only positions covering a hit count, and each extra hit explained multiplies the weight by 20, which makes the AI follow a line.

## Match flow

`gameStore` shows each shot in three phases:

```
aim -> inflight -> impact -> aim, handoff or result
```

`inflight` starts the sound and projectile. `impact` shows the result and the boards that record it. After a hit the same player returns to `aim`; only a miss leads to the opponent or the cover screen. At most one timer is pending, and leaving a match cancels it. `quitPrompt` can open over any match screen.

On one device the store referees the match itself: `impact` applies `fire`. Online it only presents what the server reports:

- The player's own shot takes off at once. Its result waits until the projectile arrives.
- Reports queue up, so a quick run of enemy hits is still shown shot by shot.
- A report marked `sync`, sent after a reconnect, clears the queue and whatever is on screen.

## Online play

```
browser A                server                    browser B
gameStore                Rooms -> Room             gameStore
   |                        |                         |
onlineStore              sockets.ts                onlineStore
   |                        |                         |
Connection <-- /api/ws --> two seats <-- /api/ws --> Connection
```

**Protocol.** `protocol.ts` defines every message. Browsers send `create`, `join`, `resume`, `deploy`, `fire`, `rematch` and `leave`. The server answers with `seated`, `room`, `refused` and `beat`. A `room` message always carries the whole situation as that player may see it, so a lost message cannot leave two screens out of step.

**Referee.** A `Room` consists of two seats. Each records only its player's own choices: the fleet, the shots in order, the wish for a rematch. `standingOf` replays both records with the engine, and stage, turn and boards follow from that. Every action is checked: the sender has to hold the seat, have the turn and pick an open cell, and a fleet has to be complete and legal. Whatever does not fit is answered with the current situation. `Rooms` hands out codes and knows nothing about sockets, which is why the tests can play complete matches against it in memory.

**Trust.** `readClientMessage` turns anything malformed into `null`, which closes the connection. Messages are limited to 4 KB and to 5 per second after a burst of 20.

**Lost connections.** Each player holds a secret token for their seat. `Connection` notices silence, because the server speaks at least every 15 seconds, then calls back and presents the token. The seat is kept for three minutes. The tab's own storage keeps the token through a reload, and a copy in the browser lets a closed tab return through the invitation. When the player goes to another page, `Connection` hangs up by itself and calls again on their return: browsers keep such a page for the Back button, line and all, so the player would still look present.

**One address.** The page always connects to the address it came from. `server/index.ts` serves the built game and the WebSocket on one port. The same rooms run inside the Vite development server through the `referee` plugin in `vite.config.ts`.

**Invitations.** The link uses the address the page was opened with. If that is `localhost`, it uses the network address reported by the server.

On a server of its own, rooms live in memory. Nothing is stored on disk, and no names or results are kept once a room has closed.

### On Vercel

There the server is a function, which changes three things.

**Several servers.** Vercel starts and stops copies of the function as it likes, so two opponents can be connected to different ones. The copies share the seats through a `Store`, for which `server/vercel.ts` uses Vercel's Runtime Cache:

- Each server keeps its own copy of the rooms its players are in. Once a second it looks for news about opponents connected elsewhere.
- Only the server a player is connected to writes that player's seat. Because the match follows from the two seats, two servers never have to agree on anything else.
- When a player connects again, the seat gets a later `claim`. The copy with the latest claim counts, so an old connection has no say any more.
- The cache may fail or forget without saying so. Whatever is written is therefore read once more, and a seat that has gone missing is written again.
- Every 15 seconds a server repeats that its players are present. Its word counts for 45 seconds, so the others notice when a server and its player vanish together.

Shared seats leave the cache two hours after their last change at the latest. A seat can therefore outlive an update of the server. If it records a shot that the rules no longer allow, the replay leaves that shot out.

**Sudden sleep.** When the last connection of a copy closes, Vercel puts the copy to sleep, even in the middle of a sentence. So `sockets.ts` lets go of a connection only after the other copies have been told.

**Five minutes.** Vercel cuts every connection after that time. From minute four, `sockets.ts` marks its beats with `renew`. `Connection` then opens a second line and changes over when no shot is in the air. The first line stays until the second is answered, so neither player notices.

## Rendering

- Board cells are memoised and use delegated events, so moving the pointer does not re-render 100 cells.
- `BattleFx` keeps its particles outside React and stops its frame loop when idle.
- Radar animations are pinned to the document clock, which keeps blips in step with the beam.

## The storm

`weatherAt(mood, time)` gives wind, rain, sea and sun, each from 0 to 1. `strikesOf(cycle)` lists the lightning of a cycle. Both are pure, so any moment can be drawn or heard again exactly. `weatherClock` holds the current time and mood; it stops while the tab is hidden.

React Three Fiber only hosts the canvas. `Storm.frame` draws each frame in this order:

1. **Waves** (`WavePass`): 144 waves in three bands are summed into textures for height, slope and foam. `WaveField` evaluates the same waves in TypeScript.
2. **Ship** (`ShipMotion`): water height at 14 points along the hull drives springs for heave, pitch and roll, so the ship rides the waves you see. A plunging bow throws spray and makes a sound.
3. **Clouds** (`CloudPass`): rays march through a noise volume into a small texture, one third per frame. The clouds part around the sun during the calm.
4. **Reflection**: ship and title are drawn upside down at a third of the size.
5. **Scene**: ship, title, ocean, sky, lightning, spray and rain in HDR. All materials share the uniforms and light functions in `atmosphere.ts`.
6. **Lens**: sun shafts, glow, tone curve, antialiasing and grain. This step also enlarges a reduced picture to full size.

The camera stays level and shifts its projection instead of tilting, which fixes the horizon at a known height. An HTML heading stands at the same place as the 3D title. It serves screen readers and shows while the scene loads.

`Pacer` caps the frame rate and shrinks the working picture on slow graphics. If fewer pixels do not make frames faster, the display itself is slow and the full size returns. A lost graphics context fades to the CSS sea and rebuilds the scene when it comes back.

## Sound

`AudioEngine` creates nothing before the first user gesture. Every 80 ms it reads the weather and moves the layers of `StormSound`. `createThunder` computes each clap from its strike: the channel is a crooked line kilometres long, and every piece is heard after its own distance. The delay after the flash is shortened to a third, so a clap still belongs to its flash. Long sounds are computed in a worker to keep frames smooth.

During play the storm is muffled, as if heard below deck. The engine sleeps while muted or hidden.

## Design system

Tokens live in `@theme` in `src/index.css`: palette, Saira (interface) and JetBrains Mono (coordinates and data), three corner radii, one hairline colour, one easing curve. Results differ by shape as well as colour.

The **Reduced** effects setting follows the system preference on first visit. It replaces the storm with one still picture, removes particles and looping animation, and shortens turn timing.

## Tests

`npm test` runs without a browser.

| Area | What is checked |
|---|---|
| Engine and AI | Placement, both fleets, attacks, closed water, turn order, win conditions, AI strength and fairness |
| Match flow | `gameStore` in all three modes with fake timers. The online part plays against the real `Rooms` |
| Server | Joining, reconnecting, leaving, rematches, illegal moves, limits, and that no message carries a hidden ship |
| Several servers | Whole matches between servers that vanish at random and a shared memory that fails, without a lost or doubled shot |
| Connection | Calling back after a cut, and the change to a new line |
| Protocol and links | Malformed messages, room codes, invitation addresses |
| Weather, sea and sound | No jumps in the weather, lightning below the limit for flashing content, an upright ship, thunder within range, `Pacer` on fast and slow machines |
