import { Mark } from '@/components/board/Mark';
import { ShipSilhouette } from '@/components/board/ShipSilhouette';
import { Button } from '@/components/ui/Button';
import { PageShell } from '@/components/ui/ScreenShell';
import { FLEETS, SHIP_LIST, type FleetKind, type PublicCell, type ShipClass } from '@/engine';
import { FLEET_TEXT, cellsText } from '@/lib/fleetText';
import { RETURN_MINUTES } from '@/online/protocol';
import { useGame } from '@/state/gameStore';

const LEGEND: readonly { state: PublicCell; name: string; text: string }[] = [
  { state: 'unknown', name: 'Unknown', text: 'Not attacked yet.' },
  { state: 'miss', name: 'Miss', text: 'Open water.' },
  { state: 'hit', name: 'Hit', text: 'A ship is damaged here.' },
  { state: 'sunk', name: 'Sunk', text: 'Every cell of the ship is hit.' },
  { state: 'closed', name: 'Closed', text: 'Next to a wreck. Nobody can fire here.' },
];

const STEPS = [
  ['Deploy', 'Drag each ship onto the grid, or select it and pick a cell. Press R or use Rotate to turn it. Ships stay inside the grid and, by default, keep one clear cell around them.'],
  ['Take turns', 'Call a coordinate such as C5. Columns run A to J and rows run 1 to 10. Every hit earns another shot, so you keep firing until you miss. Then the turn passes.'],
  ['Read the water', 'Hits line up along a ship. Once it sinks its outline appears, and the wreck and every cell around it are closed. No other ship can lie there, so neither side can fire there again.'],
  ['Win', 'Destroy all ten enemy ships before yours are lost. The loser then gets to see where the winner had hidden the rest.'],
  ['Play online', `Open a room and send its link or code to your opponent on another computer. If a connection drops, the match waits ${RETURN_MINUTES} minutes for that player to return.`],
] as const;

const KINDS: readonly FleetKind[] = ['patrol', 'carrier'];
const countIn = (kind: FleetKind, ship: ShipClass) => FLEETS[kind].find((squadron) => squadron.ship === ship)?.count ?? 0;

export function HowToPlay() {
  const navigate = useGame((state) => state.navigate);
  return (
    <PageShell title="How to play" className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
      <ol className="grid gap-7">
        {STEPS.map(([title, text]) => (
          <li key={title}>
            <h2 className="mb-1 text-xl font-semibold">{title}</h2>
            <p className="max-w-[62ch] text-ink/85">{text}</p>
          </li>
        ))}
        <li>
          <Button variant="primary" onClick={() => navigate('modes')}>Choose a battle</Button>
        </li>
      </ol>
      <div className="panel divide-y divide-line px-5 sm:px-6">
        <section aria-labelledby="legend" className="py-6">
          <h2 id="legend" className="mb-4 text-lg font-semibold">Chart symbols</h2>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {LEGEND.map(({ state, name, text }) => (
              <div key={state} className="grid grid-cols-[2.5rem_1fr] items-center gap-x-3">
                <dt className="contents font-medium">
                  <span className="relative row-span-2 size-10 border border-line-strong bg-tactical"><Mark state={state} /></span>
                  <span className="self-end leading-tight font-medium">{name}</span>
                </dt>
                <dd className="self-start text-sm leading-snug text-mute">{text}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-labelledby="fleet" className="py-6">
          <h2 id="fleet" className="text-lg font-semibold">Two fleets of ten</h2>
          <p className="mb-3 text-sm text-mute">Choose one before the match. Both sides sail the same ships.</p>
          <table className="w-full">
            <thead className="align-bottom text-sm text-mute">
              <tr>
                <th scope="col" colSpan={2} className="py-1.5 text-left font-normal">Ship</th>
                {KINDS.map((kind) => (
                  <th key={kind} scope="col" className="py-1.5 pl-6 text-right leading-tight font-normal">{FLEET_TEXT[kind].name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SHIP_LIST.map(({ id, name, length }) => (
                <tr key={id} className="border-t border-line">
                  <th scope="row" className="py-1.5 pr-3 text-left leading-tight font-normal whitespace-nowrap">
                    {name}
                    <span className="block text-xs text-mute">{cellsText(length)}</span>
                  </th>
                  <td className="w-full py-1.5">
                    <span className="block max-w-36">
                      <span className="block" style={{ width: `${length * 20}%` }}><ShipSilhouette ship={id} className="block w-full" /></span>
                    </span>
                  </td>
                  {KINDS.map((kind) => {
                    const count = countIn(kind, id);
                    return (
                      <td key={kind} className={`data py-1.5 pl-6 text-right ${count === 0 ? 'text-mute' : ''}`}>
                        {count === 0 ? 'none' : count}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section aria-labelledby="keys" className="py-6">
          <h2 id="keys" className="mb-2 text-lg font-semibold">Keyboard</h2>
          <p className="text-ink/85">
            Tab to a grid, move with the arrow keys, and press Enter to place or fire. R rotates the selected ship and Delete takes it back to port.
          </p>
        </section>
      </div>
    </PageShell>
  );
}
