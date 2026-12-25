import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { BEAT_SECONDS, SOCKET_PATH, type ClientMessage, type ServerMessage } from '../src/online/protocol';
import { attachRooms, type Host } from './sockets';

/* The rooms behind real connections. What happens inside a room is covered by rooms.test.ts. */

let server: Server;
const dialled: WebSocket[] = [];
async function start(host: Host) {
  server = createServer((_, response) => response.end('page'));
  attachRooms(server, host);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}
async function stop() {
  for (const socket of dialled.splice(0)) socket.terminate();
  server.close();
  await once(server, 'close');
}
beforeEach(() => start({ origins: () => ['http://192.168.1.5:3000'] }));
afterEach(stop);

const address = (scheme: string, path = '') => `${scheme}://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;

async function dial() {
  const socket = new WebSocket(address('ws', SOCKET_PATH));
  dialled.push(socket);
  const heard: ServerMessage[] = [];
  const closed = new Promise<number>((resolve) => socket.on('close', resolve));
  socket.on('message', (data) => heard.push(JSON.parse(String(data)) as ServerMessage));
  await once(socket, 'open');
  return {
    socket, heard, closed,
    say: (message: ClientMessage) => socket.send(JSON.stringify(message)),
    /** The first message of a type, waiting for it if need be. */
    async hear<T extends ServerMessage['type']>(type: T, after = 0) {
      for (;;) {
        const found = heard.slice(after).find((message) => message.type === type);
        if (found) return found as Extract<ServerMessage, { type: T }>;
        await once(socket, 'message');
      }
    },
  };
}
const create: ClientMessage = { type: 'create', name: 'Ali', rules: { fleet: 'patrol', noTouching: true } };

it('brings two players together and notices when one is cut off', async () => {
  const host = await dial();
  host.say(create);
  const { code } = await host.hear('seated');
  const guest = await dial();
  guest.say({ type: 'join', name: 'Vali', code });
  expect((await guest.hear('room')).room).toMatchObject({ stage: 'deploy', rival: { name: 'Ali', state: 'present' } });

  const seen = host.heard.length;
  guest.socket.terminate();
  await expect.poll(() => host.heard.slice(seen).at(-1)).toMatchObject({ room: { rival: { name: 'Vali', state: 'away' } } });
});

it('leaves ordinary pages on the same port alone', async () => {
  expect(await (await fetch(address('http', SOCKET_PATH))).text()).toBe('page');
});

it('hangs up on floods, oversized and binary messages, and keeps serving everybody else', async () => {
  const [flood, large, binary, honest] = await Promise.all([dial(), dial(), dial(), dial()]);
  flood.say(create);
  for (let i = 0; i < 60; i++) flood.say({ type: 'fire', cell: 0 });
  large.socket.send('x'.repeat(10_000));
  binary.socket.send(Buffer.from([1, 2, 3]));
  expect(await Promise.all([flood.closed, large.closed, binary.closed])).toEqual([1008, 1009, 1008]);
  honest.say(create);
  expect((await honest.hear('seated')).origins).toEqual(['http://192.168.1.5:3000']);
});

it('asks for a new connection before the host would cut this one, then ends it in good order', async () => {
  await stop();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  try {
    const works: Promise<void>[] = [];
    let isFinished = false;
    await start({ limit: 300, finish: (work) => works.push(work.then(() => void (isFinished = true))) });
    const player = await dial();
    player.say(create);
    await player.hear('seated');
    /** Seconds on the connection, and whether the browser was asked to renew it by then. */
    const asked: number[] = [];
    let seconds = 0;
    while (player.socket.readyState === WebSocket.OPEN && seconds < 600) {
      // The host knows from the start that there is work to wait for.
      expect([works.length, isFinished]).toEqual([1, false]);
      const before = player.heard.length;
      vi.advanceTimersByTime(BEAT_SECONDS * 1000);
      seconds += BEAT_SECONDS;
      // Time for the beat to arrive and for the browser's sign of life to come back.
      await new Promise((resolve) => setTimeout(resolve, 15));
      if (player.heard.slice(before).some((message) => message.type === 'beat' && message.renew)) asked.push(seconds);
    }
    expect(asked).toEqual([255, 270]);
    expect([seconds, await player.closed]).toEqual([285, 1006]);
    await works[0];
  } finally {
    vi.useRealTimers();
  }
});
