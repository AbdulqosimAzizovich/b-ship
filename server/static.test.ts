import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { serveFolder } from './static';

let root: string;
let server: Server;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'battleship-'));
  mkdirSync(join(root, 'dist/assets'), { recursive: true });
  writeFileSync(join(root, 'secret.txt'), 'secret');
  writeFileSync(join(root, 'dist/index.html'), '<title>Battleship</title>');
  writeFileSync(join(root, 'dist/assets/app-1a2b.js'), 'play();'.repeat(200));
  server = createServer(serveFolder(join(root, 'dist'))).listen(0, '127.0.0.1');
  await once(server, 'listening');
});
afterAll(() => {
  server.close();
  rmSync(root, { recursive: true });
});

/** Sends the path exactly as written, where fetch would tidy it first. */
const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<{ status: number; headers: NodeJS.Dict<string | string[]>; size: number }>((resolve, reject) => {
    request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method, headers }, (response) => {
      let size = 0;
      response.on('data', (chunk: Buffer) => (size += chunk.length));
      response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, size }));
    }).on('error', reject).end();
  });

it('serves the page fresh and its assets for good', async () => {
  expect(await get('/?from=chat')).toMatchObject({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
  expect(await get('/assets/app-1a2b.js')).toMatchObject({ status: 200, size: 1400, headers: { 'cache-control': expect.stringContaining('immutable') } });
});
it('compresses text for browsers that can unpack it', async () => {
  const packed = await get('/assets/app-1a2b.js', { 'accept-encoding': 'gzip, br' });
  expect(packed.headers['content-encoding']).toBe('br');
  expect(packed.size).toBeLessThan(100);
  expect(await get('/assets/app-1a2b.js', { 'accept-encoding': 'gzip, br' }, 'HEAD')).toMatchObject({ status: 200, size: 0 });
});
it('never leaves its folder', async () => {
  for (const path of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '//secret.txt', '/..\\secret.txt', '/missing.js']) {
    expect((await get(path)).status).toBe(404);
  }
  expect((await get('/', {}, 'POST')).status).toBe(405);
});
