import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { BEAT_SECONDS, SOCKET_PATH, type ServerMessage } from '../src/online/protocol';
import { Rooms, type Link } from './rooms';

/** The largest honest message, a whole fleet, stays well below this many bytes. */
const MAX_MESSAGE = 4096;
/** Messages a connection may send at once, and how many more it earns per second. */
const BURST = 20;
const RATE = 5;

/** Opens the rooms to players on an HTTP server. `origins` lists addresses other computers can use to reach it. */
export function attachRooms(server: Server, origins: () => readonly string[]): void {
  const rooms = new Rooms(origins);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  /** Connections that have answered since the last beat. */
  const alive = new WeakSet<WebSocket>();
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
    socket.on('pong', () => alive.add(socket));
    socket.on('message', (data, isBinary) => {
      const now = Date.now();
      allowance = Math.min(BURST, allowance + ((now - last) / 1000) * RATE) - 1;
      last = now;
      if (isBinary || allowance < 0) socket.close(1008);
      else conversation.receive(String(data));
    });
    socket.on('close', () => conversation.end());
    // A broken frame ends the connection by itself; without a listener it would end the server too.
    socket.on('error', () => {});
  });

  // A cable pulled out sends no goodbye, so both ends listen for the beat.
  const beat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.delete(socket)) {
        socket.terminate();
        continue;
      }
      socket.ping();
      say(socket, { type: 'beat' });
    }
  }, BEAT_SECONDS * 1000);
  server.on('close', () => {
    clearInterval(beat);
    rooms.close();
    sockets.close();
  });
}
