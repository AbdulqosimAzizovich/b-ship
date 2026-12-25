import type { Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { BEAT_SECONDS, SOCKET_PATH, type ServerMessage } from '../src/online/protocol';
import { Rooms, type Link } from './rooms';
import type { Store } from './store';

/** The largest honest message, a whole fleet, stays well below this many bytes. */
const MAX_MESSAGE = 4096;
/** Messages a connection may send at once, and how many more it earns per second. */
const BURST = 20;
const RATE = 5;
/** With a time limit, a player is asked to renew the connection four beats before it, and cut off two beats before it. */
const RENEW_BEATS = 4;
const CUT_BEATS = 2;

/** What is special about the place the server runs in. A computer of one's own needs none of it. */
export interface Host {
  /** Lists addresses other computers can use to reach this server. */
  readonly origins?: () => readonly string[];
  /** Memory shared by all servers, where there can be several. */
  readonly store?: Store;
  /** Seconds after which every connection is cut. */
  readonly limit?: number;
}

interface Call {
  /** Whether the browser has answered since the last beat. */
  isAnswered: boolean;
  /** When the connection reaches the limit. */
  readonly end: number;
  /** Tells everybody who has to know that the connection is over. */
  readonly sayGoodbye: () => Promise<void>;
}

/** Opens the rooms to players on an HTTP server. */
export function attachRooms(server: Server, { origins, store, limit = Infinity }: Host = {}): void {
  const rooms = new Rooms(origins, store);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  const calls = new WeakMap<WebSocket, Call>();
  const say = (socket: WebSocket, message: ServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };

  server.on('upgrade', (request, wire, head) => {
    // Other paths are left alone: in development Vite listens on the same server.
    if (request.url?.split('?')[0] !== SOCKET_PATH) return;
    sockets.handleUpgrade(request, wire, head, (socket) => sockets.emit('connection', socket, wire));
  });

  sockets.on('connection', (socket: WebSocket, wire: Duplex) => {
    const link: Link = { send: (message) => say(socket, message), close: () => socket.close() };
    const conversation = rooms.connect(link);
    let allowance = BURST;
    let last = Date.now();
    let goodbye: Promise<void> | undefined;
    const call: Call = { isAnswered: true, end: last + limit * 1000, sayGoodbye: () => (goodbye ??= conversation.end()) };
    calls.set(socket, call);
    // Some hosts stop a server the moment its last connection has closed. So none is let go before the goodbye.
    const letGo = wire.end.bind(wire);
    wire.end = (() => {
      void call.sayGoodbye().finally(() => letGo());
      return wire;
    }) as Duplex['end'];
    socket.on('close', call.sayGoodbye);
    socket.on('pong', () => {
      call.isAnswered = true;
    });
    socket.on('message', (data, isBinary) => {
      const now = Date.now();
      allowance = Math.min(BURST, allowance + ((now - last) / 1000) * RATE) - 1;
      last = now;
      if (isBinary || allowance < 0) socket.close(1008);
      else conversation.receive(String(data));
    });
    // A broken frame ends the connection by itself; without a listener it would end the server too.
    socket.on('error', () => {});
  });

  // A cable pulled out sends no goodbye, so both ends listen for the beat.
  const beat = setInterval(() => {
    for (const socket of sockets.clients) {
      const call = calls.get(socket)!;
      const left = (call.end - Date.now()) / 1000 / BEAT_SECONDS;
      if (!call.isAnswered || left < CUT_BEATS) {
        void call.sayGoodbye().finally(() => socket.terminate());
        continue;
      }
      call.isAnswered = false;
      socket.ping();
      say(socket, { type: 'beat', ...(left < RENEW_BEATS ? { renew: true } : {}) });
    }
  }, BEAT_SECONDS * 1000);
  server.on('close', () => {
    clearInterval(beat);
    rooms.close();
    sockets.close();
  });
}
