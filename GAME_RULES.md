# Game rules

## Goal

Destroy all ten enemy ships before yours are destroyed.

## Board

Each side has a 10x10 grid. Columns are A to J, rows are 1 to 10. C5 is column C, row 5.

## Fleets

Both sides sail the same ten ships. Whoever sets up the match chooses one of two fleets.

| Ship | Cells | Patrol fleet | Carrier fleet |
|---|---|---|---|
| Carrier | 5 | none | 1 |
| Battleship | 4 | 1 | 2 |
| Cruiser | 3 | 1 | 2 |
| Submarine | 3 | 1 | 1 |
| Destroyer | 2 | 3 | 4 |
| Patrol Boat | 1 | 4 | none |
| **Cells in total** | | 20 | 30 |

- Both fleets follow one pattern: one ship of the longest length, two of the next, then three, then four of the shortest.
- One-cell Patrol Boats and the five-cell Carrier never sail together.
- The opponent knows which ships are in the fleet, but not where they are.

## Deployment

- Ships lie horizontally or vertically, never diagonally.
- Ships stay inside the grid and never overlap.
- Ships may not touch, not even at a corner. This traditional rule is on by default and can be turned off in Settings. A change applies from the next match.

## Turns

- You fire at a cell that has not been attacked.
- A hit, including one that sinks a ship, earns another shot. This goes on until you miss.
- A miss passes the turn to the opponent.

Who fires first:

| Mode | First shot |
|---|---|
| Single player | You |
| Local multiplayer | The first player |
| Online multiplayer | Chance decides the first match of a room. In every rematch the other player begins |

## Results

| Result | Symbol | Meaning |
|---|---|---|
| Miss | Ring | Open water |
| Hit | Diamond | Part of a ship |
| Sunk | Cross and ship outline | Every cell of that ship is hit |

With the no-touching rule on, untouched cells around a wreck are shaded because they cannot hold a ship. You can still fire at them.

The match ends as soon as one fleet is destroyed. There are no draws.

## Statistics

- **Shots fired**: every shot by that player.
- **Total turns**: how often that player had the turn. A run of hits counts as one turn.
- **Accuracy**: hits divided by shots, rounded to a whole percent.

## Computer opponent

| Level | Behaviour |
|---|---|
| Easy | Fires at random untouched cells and ignores earlier hits |
| Medium | Fires at random until it hits, then at cells next to the hit until the ship sinks. It leaves shaded water alone |
| Hard | Counts every position the surviving ships could still occupy and fires at the likeliest cell. After a hit, it only considers positions that explain it |

At every level the computer knows only what a human opponent would see: its own shots, their results, and ships already sunk.

## Local multiplayer

Players deploy in turn, in private. After a miss a cover screen asks for the device to be passed on. It shows the shots of that turn and no board. The next board appears only when that player confirms.

## Online multiplayer

- One player opens a room. Their fleet and their no-touching setting apply to both sides.
- The opponent joins with the link or the room code. A room holds two players.
- Both place their ships at the same time. The battle begins once both have confirmed.
- When a connection drops, the match waits three minutes for that player.
- After a reload the page returns to the match by itself. After closing the tab, the link or the code leads back to the same seat, in the same browser.
- A player who leaves a battle, or does not return in time, loses it. If that happens during deployment, the room stays open for another opponent.
- After a match, **Rematch** starts another one with the same fleet as soon as both players choose it.
- A room closes when nobody has acted in it for an hour.
