import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import { getCache, waitUntil } from '@vercel/functions';
import { attachRooms } from './sockets';

/*
 * The referee as a Vercel Function. The build puts it into dist-server, and api/ws.js hands it to Vercel.
 *
 * Vercel sends the pages itself. It runs as many copies of this server as it sees fit, stops them
 * when it likes and cuts every connection after five minutes. So the rooms are kept in its shared
 * cache, and players change to a new connection in time.
 */

/** Seconds. The most the free plan allows, and what every plan gives without asking. */
const LONGEST_CONNECTION = 300;
/** Seconds the cache keeps a seat. A room closes after an hour without a move, so older ones are of no use. */
const KEEP = 2 * 60 * 60;

/** Pages never ask here, only players' connections do. */
const server = createServer((_, response) => response.writeHead(426).end('Players connect here with a WebSocket.'));

/** The cache answers on behalf of a request. Rooms outlive theirs, so they borrow the latest one. */
let inRequest = AsyncLocalStorage.snapshot();
server.on('upgrade', () => {
  inRequest = AsyncLocalStorage.snapshot();
});

const cache = getCache({ namespace: 'battleship' });
attachRooms(server, {
  store: {
    get: (key) => inRequest(() => cache.get(key)),
    set: (key, value) => inRequest(() => cache.set(key, value, { ttl: KEEP })),
  },
  limit: LONGEST_CONNECTION,
  finish: waitUntil,
});

export default server;
