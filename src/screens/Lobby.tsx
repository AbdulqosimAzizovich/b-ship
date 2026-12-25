import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FleetPyramid } from '@/components/fleet/FleetPyramid';
import { Button } from '@/components/ui/Button';
import { PageShell } from '@/components/ui/ScreenShell';
import { copyText } from '@/lib/copyText';
import { FLEET_TEXT } from '@/lib/fleetText';
import { invitationTo } from '@/online/invitation';
import { useOnline } from '@/online/onlineStore';
import type { RoomView } from '@/online/protocol';
import { useGame } from '@/state/gameStore';

/** An open room, waiting for its second player. */
export function Lobby() {
  const quit = useGame((state) => state.quitToMenu);
  const room = useOnline((state) => state.room);
  return (
    <PageShell title="Your room" onBack={quit}>
      {room ? <OpenRoom room={room} /> : <p role="status" className="text-lg text-ink/85">Returning to your match.</p>}
    </PageShell>
  );
}

function OpenRoom({ room: { code, rules, rival } }: { room: RoomView }) {
  const origins = useOnline((state) => state.origins);
  const invitation = invitationTo(code, window.location, origins);
  const news = !rival ? 'Waiting for your opponent to join.'
    : rival.state === 'gone' ? `${rival.name} left. Waiting for a new opponent.`
    : `${rival.name} has joined.`;
  return (
    <div className="panel grid max-w-4xl divide-line max-md:divide-y md:grid-cols-[minmax(0,1fr)_auto] md:divide-x">
      <div className="grid content-start gap-6 p-5 sm:p-8">
        <p role="status" className="flex items-center gap-4 text-lg">
          <span aria-hidden className="relative size-9 shrink-0 overflow-hidden rounded-full border border-line-strong bg-abyss">
            <span className="radar-sweep absolute inset-0 [--sweep-duration:2.6s]" />
          </span>
          {news}
        </p>
        <div>
          <p className="text-sm text-mute">Room code</p>
          <p className="data text-[clamp(2.5rem,11vw,4.5rem)] leading-tight font-semibold tracking-[0.12em]">{code}</p>
        </div>
        {invitation ? (
          <InvitationLink {...invitation} />
        ) : (
          <p className="max-w-[60ch] text-warn">
            Only this computer can open the game right now. Start it with <code className="data">npm run online</code> to
            invite somebody.
          </p>
        )}
      </div>
      <div className="grid content-start gap-4 p-5 sm:p-8">
        <div>
          <h2 className="font-semibold">{FLEET_TEXT[rules.fleet].name}</h2>
          <p className="text-sm text-mute">{rules.noTouching ? 'Ships may not touch.' : 'Ships may touch.'}</p>
        </div>
        <div className="[--unit:1.5rem]"><FleetPyramid kind={rules.fleet} /></div>
      </div>
    </div>
  );
}

function InvitationLink({ url, nearby }: { url: string; nearby: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2500);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div className="grid gap-3">
      <div>
        <p className="text-sm text-mute">Link for your opponent</p>
        <p className="data text-[0.9375rem] break-all select-all">{url}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="primary"
          className="min-w-36"
          icon={copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          onClick={async () => setCopied(await copyText(url))}
        >
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        <span role="status" className="text-sm text-mute">
          {copied === false ? 'Copying is blocked here. Select the link and copy it yourself.' : ''}
        </span>
      </div>
      {nearby && (
        <p className="max-w-[60ch] text-sm text-mute">
          This address works for computers on the same network as this one, by Wi-Fi or cable.
        </p>
      )}
    </div>
  );
}
