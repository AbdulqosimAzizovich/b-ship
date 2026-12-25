import { AsyncResource } from 'node:async_hooks';
import type { Server } from 'node:http';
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
  /** Keeps the server awake for work that outlasts the last connection. */
  readonly finish?: (work: Promise<void>) => void;
}

/** Opens the rooms to players on an HTTP server. */
export function attachRooms(server: Server, { origins, store, limit = Infinity, finish }: Host = {}): void {
  const rooms = new Rooms(origins, store);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  /** Connections that have answered since the last beat. */
  const alive = new WeakSet<WebSocket>();
  /** When each connection reaches the limit. */
  const ends = new WeakMap<WebSocket, number>();
  const say = (socket: WebSocket, message: ServerMessage) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };

  server.on('upgrade', (request, socket, head) => {
    // Other paths are left alone: in development Vite listens on the same server.
    if (request.url?.split('?')[0] !== SOCKET_PATH) return;
    sockets.handleUpgrade(request, socket, head, (opened) => sockets.emit('connection', opened));
  });

  sockets.on('connection', (socket: WebSocket) => {
    const link: Link = { send: (message) => say(socket, message), close: () => socket.close() };
    const conversation = rooms.connect(link);
    let allowance = BURST;
    let last = Date.now();
    alive.add(socket);
    ends.set(socket, last + limit * 1000);
    socket.on('pong', () => alive.add(socket));
    socket.on('message', (data, isBinary) => {
      const now = Date.now();
      allowance = Math.min(BURST, allowance + ((now - last) / 1000) * RATE) - 1;
      last = now;
      if (isBinary || allowance < 0) socket.close(1008);
      else conversation.receive(String(data));
    });
    // A host that counts work by request has to see that this work belongs to the one that opened the connection.
    socket.on('close', AsyncResource.bind(() => {
      const work = conversation.end();
      finish?.(work);
    }));
    // A broken frame ends the connection by itself; without a listener it would end the server too.
    socket.on('error', () => {});
  });

  // A cable pulled out sends no goodbye, so both ends listen for the beat.
  const beat = setInterval(() => {
    for (const socket of sockets.clients) {
      const left = (ends.get(socket)! - Date.now()) / 1000 / BEAT_SECONDS;
      if (!alive.delete(socket) || left < CUT_BEATS) {
        socket.terminate();
        continue;
      }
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
