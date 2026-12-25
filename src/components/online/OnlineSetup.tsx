import { useState } from 'react';
import { FleetPicker } from '@/components/fleet/FleetPicker';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { TextField } from '@/components/ui/TextField';
import { useOnline, type Problem } from '@/online/onlineStore';
import { CODE_LENGTH, NAME_LIMIT, cleanCode } from '@/online/protocol';
import { useGame } from '@/state/gameStore';
import { useSettings } from '@/state/settingsStore';

const PROBLEMS: Record<Problem, string> = {
  'unknown-room': 'No room has this code. Check it with your opponent, or open a room yourself.',
  'room-full': 'Two players are already in this room. Ask for a new code, or open a room yourself.',
  'server-full': 'Every room is taken right now. Try again in a few minutes.',
  closed: 'The room has closed. Open a new one to play again.',
  replaced: 'This match moved to another window of your browser.',
  unreachable: 'The game server does not answer. Check your connection and try again.',
};

/** Opens a room for an opponent on another computer, or enters one. An invitation can only be entered. */
export function OnlineSetup({ invited = false }: { invited?: boolean }) {
  const invitation = useGame((state) => state.invitation);
  const { commander, fleet, noTouching, update } = useSettings();
  const { link, problem, host, join, clearProblem } = useOnline();
  const [side, setSide] = useState<'host' | 'join'>(invited ? 'join' : 'host');
  const [code, setCode] = useState(invitation);
  const busy = link === 'connecting';
  const joining = side === 'join';

  return (
    <form
      className="setup"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (joining) join(commander, code);
        else host(commander, { fleet, noTouching });
      }}
    >
      <div className="grid content-start gap-5">
        {!invited && (
          <Segmented
            label="Online match"
            value={side}
            options={[{ value: 'host', label: 'Open a room' }, { value: 'join', label: 'Join a room' }]}
            onChange={(next) => {
              setSide(next);
              clearProblem();
            }}
          />
        )}
        <p className="max-w-[60ch] text-ink/85">
          {joining
            ? 'Your opponent has opened a room and chosen the fleet. Enter your name and the room code to join.'
            : 'You choose the fleet. Then send the room code to your opponent, who plays on another computer.'}
        </p>
        <TextField
          label="Your name"
          value={commander}
          maxLength={NAME_LIMIT}
          placeholder="Commander"
          autoFocus={invited}
          onChange={(event) => update({ commander: event.target.value })}
        />
      </div>
      <div className="grid content-start gap-5">
        {joining ? (
          <TextField
            label="Room code"
            value={code}
            // The answer always concerns the code on screen.
            readOnly={busy}
            // Leaves space for a code pasted with blanks or dashes.
            maxLength={CODE_LENGTH * 3}
            autoCapitalize="characters"
            spellCheck={false}
            className="data min-h-18 text-3xl font-semibold tracking-[0.2em] uppercase"
            onChange={(event) => {
              setCode(cleanCode(event.target.value));
              clearProblem();
            }}
          />
        ) : (
          <FleetPicker />
        )}
        {problem && <p role="alert" className="text-[#ff8f9b]">{PROBLEMS[problem]}</p>}
        <Button
          type="submit"
          variant="primary"
          className="min-h-13 text-base"
          disabled={busy || (joining && code.length < CODE_LENGTH)}
        >
          {busy ? 'Connecting' : joining ? 'Join the battle' : 'Open the room'}
        </Button>
      </div>
    </form>
  );
}
