import { describe, expect, it } from 'vitest';
import { createRng, randomFleet } from '@/engine';
import { cleanCode, cleanName, readClientMessage } from './protocol';

const RULES = { fleet: 'patrol', noTouching: true } as const;
const read = (value: unknown) => readClientMessage(JSON.stringify(value));

describe('messages from a browser', () => {
  it('reads every kind of message', () => {
    const fleet = randomFleet(createRng(1), RULES);
    for (const message of [
      { type: 'create', name: 'Ali', rules: RULES },
      { type: 'join', name: 'Vali', code: 'K7PQM' },
      { type: 'join', name: 'Vali', code: 'K7PQM', token: 'abc' },
      { type: 'resume', code: 'K7PQM', token: 'abc' },
      { type: 'deploy', fleet },
      { type: 'fire', cell: 99 },
      { type: 'rematch' },
      { type: 'leave' },
    ]) expect(read(message)).toEqual(message);
  });
  it('rejects anything malformed', () => {
    const fleet = randomFleet(createRng(1), RULES);
    const bent = (patch: object) => ({ type: 'deploy', fleet: [{ ...fleet[0], ...patch }, ...fleet.slice(1)] });
    for (const message of [
      null, 7, 'fire', [], {}, { type: 'toString' },
      { type: 'create', name: 'A', rules: { fleet: 'toString', noTouching: true } },
      { type: 'create', name: 'A', rules: { fleet: 'patrol', noTouching: 1 } },
      { type: 'create', name: 5, rules: RULES },
      { type: 'join', name: 'A' }, { type: 'resume', code: 'K7PQM' },
      { type: 'deploy', fleet: fleet.slice(1) }, { type: 'deploy', fleet: 'all' },
      bent({ ship: 'constructor' }), bent({ row: 1.5 }), bent({ col: 10 }), bent({ row: '1' }), bent({ orientation: 'up' }),
      { type: 'fire', cell: -1 }, { type: 'fire', cell: 100 }, { type: 'fire', cell: '5' }, { type: 'fire', cell: 2.5 },
    ]) expect(read(message)).toBeNull();
    expect(readClientMessage('{')).toBeNull();
  });
  it('drops what it does not know, so nothing extra reaches the room', () => {
    expect(read({ type: 'fire', cell: 3, attacker: 1 })).toEqual({ type: 'fire', cell: 3 });
  });
});

describe('typed text', () => {
  it('finds the code in whatever was typed or pasted', () => {
    expect(cleanCode(' k7-pq m ')).toBe('K7PQM');
    expect(cleanCode('K7PQMXYZ')).toBe('K7PQM');
    expect(cleanCode('O0I1L')).toBe('');
  });
  it('keeps names short, on one line and in one piece', () => {
    expect(cleanName('  Ali\n\t Valiyev ')).toBe('Ali Valiyev');
    expect(cleanName('\u202eevil\u0000')).toBe('evil');
    expect([...cleanName('🚢'.repeat(40))]).toHaveLength(16);
    expect(cleanName('   ')).toBe('');
  });
});
