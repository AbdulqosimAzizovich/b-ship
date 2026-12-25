import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Connection } from './connection';
import type { ClientMessage, ServerMessage } from './protocol';

/* How the browser looks after its line to the server. The sockets here only pretend. */

const lines: FakeSocket[] = [];
class FakeSocket {
  static readonly OPEN = 1;
  readyState = 0;
  readonly said: ClientMessage[] = [];
  onopen?: (() => void) | null;
  onmessage?: ((event: { data: string }) => void) | null;
  onclose?: (() => void) | null;
  constructor(readonly url: string) {
    lines.push(this);
  }
  send(text: string) {
    this.said.push(JSON.parse(text) as ClientMessage);
  }
  close() {
    this.readyState = 3;
  }
  /* What happens at the other end. */
  answerCall() {
    this.readyState = 1;
    this.onopen?.();
  }
  tell(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  cut() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const greeting: ClientMessage = { type: 'resume', code: 'ABCDE', token: 't' };
const seated: ServerMessage = { type: 'seated', code: 'ABCDE', token: 't', origins: [] };
const fire: ClientMessage = { type: 'fire', cell: 7 };
let isQuiet: boolean;
let goesOn: boolean;
let heard: ServerMessage[];
let downs: number;
let connection: Connection;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { protocol: 'https:', host: 'game.example' },
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    setInterval: (run: () => void, ms: number) => setInterval(run, ms),
  }));
  lines.length = 0;
  [isQuiet, goesOn, heard, downs] = [true, true, [], 0];
  connection = new Connection({
    greeting: () => greeting,
    message: (message) => heard.push(message),
    down: () => {
      downs++;
      return goesOn;
    },
    quiet: () => isQuiet,
  });
  lines[0]!.answerCall();
  lines[0]!.tell(seated);
});
afterEach(() => {
  connection.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a line that drops', () => {
  it('is called back, with longer and longer pauses, until somebody answers', () => {
    expect(lines[0]).toMatchObject({ url: 'wss://game.example/api/ws', said: [greeting] });
    lines[0]!.cut();
    expect([downs, connection.send(fire)]).toEqual([1, false]);
    vi.advanceTimersByTime(500);
    lines[1]!.cut();
    vi.advanceTimersByTime(999);
    expect(lines).toHaveLength(2);
    vi.advanceTimersByTime(1);
    lines[2]!.answerCall();
    expect(lines[2]!.said).toEqual([greeting]);
    expect(connection.send(fire)).toBe(true);
  });
  it('is noticed by its silence', () => {
    connection.send(fire);
    vi.advanceTimersByTime(7_000);
    expect(downs).toBe(0);
    vi.advanceTimersByTime(2_000);
    expect([downs, lines[0]!.readyState]).toEqual([1, 3]);
  });
  it('is given up when nobody wants it back', () => {
    goesOn = false;
    lines[0]!.cut();
    vi.advanceTimersByTime(60_000);
    expect(lines).toHaveLength(1);
  });
});

describe('a page that is left', () => {
  const leave = () => window.dispatchEvent(new Event('pagehide'));
  const comeBack = () => window.dispatchEvent(new Event('pageshow'));

  it('hangs up, and calls again only when the Back button brings it up', () => {
    leave();
    expect([downs, lines[0]!.readyState]).toEqual([1, 3]);
    vi.advanceTimersByTime(60_000);
    expect(lines).toHaveLength(1);
    comeBack();
    lines[1]!.answerCall();
    expect(lines[1]!.said).toEqual([greeting]);
    comeBack();
    expect(lines).toHaveLength(2);
  });
  it('keeps no spare line open either', () => {
    lines[0]!.tell({ type: 'beat', renew: true });
    lines[1]!.answerCall();
    leave();
    expect(lines.map(({ readyState }) => readyState)).toEqual([3, 3]);
  });
  it('has nothing more to do with a line that was given up', () => {
    connection.close();
    comeBack();
    expect(lines).toHaveLength(1);
  });
});

describe('a line the host is about to cut', () => {
  const settle = () => vi.advanceTimersByTime(3_000);
  const askToRenew = () => lines[0]!.tell({ type: 'beat', renew: true });

  it('is followed by a new one before anybody notices', () => {
    settle();
    askToRenew();
    const [old, next] = lines as [FakeSocket, FakeSocket];
    expect(connection.send(fire)).toBe(true);
    expect(old.said.at(-1)).toEqual(fire);
    settle();
    next.answerCall();
    expect(next.said).toEqual([greeting]);
    expect(connection.send(fire)).toBe(true);
    expect(next.said).toEqual([greeting, fire]);

    // The old line stays until the server has really answered on the new one.
    next.tell({ type: 'beat' });
    expect(old.readyState).toBe(1);
    next.tell(seated);
    expect(old.readyState).toBe(3);
    expect([downs, heard.at(-1)]).toEqual([0, seated]);
    vi.advanceTimersByTime(20_000);
    expect(lines).toHaveLength(2);
  });
  it('is kept while a shot is on its way or something was just said', () => {
    connection.send(fire);
    askToRenew();
    isQuiet = false;
    lines[1]!.answerCall();
    settle();
    expect(lines[1]!.said).toEqual([]);
    isQuiet = true;
    vi.advanceTimersByTime(1_000);
    expect(lines[1]!.said).toEqual([greeting]);
  });
  it('is left at the second reminder, quiet or not', () => {
    isQuiet = false;
    askToRenew();
    lines[1]!.answerCall();
    settle();
    askToRenew();
    expect(lines[1]!.said).toEqual([greeting]);
  });
  it('does no harm if it is cut early', () => {
    isQuiet = false;
    askToRenew();
    lines[1]!.answerCall();
    lines[0]!.cut();
    expect([downs, lines[1]!.said]).toEqual([0, [greeting]]);
  });
  it('is tried again when the new one fails', () => {
    settle();
    askToRenew();
    lines[1]!.cut();
    expect(downs).toBe(0);
    askToRenew();
    lines[2]!.answerCall();
    expect(lines[2]!.said).toEqual([greeting]);
  });
  it('goes down together with the new one when the player leaves', () => {
    settle();
    askToRenew();
    lines[1]!.answerCall();
    connection.close();
    expect(lines.map(({ readyState }) => readyState)).toEqual([3, 3]);
  });
});
