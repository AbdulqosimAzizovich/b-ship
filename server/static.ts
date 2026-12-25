import { readFileSync, readdirSync } from 'node:fs';
import type { RequestListener } from 'node:http';
import { extname, join, sep } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const PACKABLE = new Set(['.css', '.html', '.js', '.svg']);

type Encoding = 'br' | 'gzip';
const PACK: Readonly<Record<Encoding, (body: Buffer) => Buffer>> = {
  br: (body) => brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
  gzip: (body) => gzipSync(body),
};

/**
 * Serves the built game. The folder is listed once at the start and only files on that list
 * are ever sent, so no request can reach anything else on the disk.
 */
export function serveFolder(folder: string): RequestListener {
  const files = new Map<string, Buffer>();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(path.slice(folder.length).split(sep).join('/').replace(/^\/*/, '/'), readFileSync(path));
  }
  const packed = new Map<string, Buffer>();

  return (request, response) => {
    const path = request.url?.split('?')[0] ?? '/';
    const name = path === '/' ? '/index.html' : path;
    const body = files.get(name);
    if (!body || (request.method !== 'GET' && request.method !== 'HEAD')) {
      response.writeHead(body ? 405 : 404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end(body ? 'Method not allowed' : 'Not found');
      return;
    }

    const kind = extname(name);
    const accepted = String(request.headers['accept-encoding'] ?? '');
    const encoding = PACKABLE.has(kind) ? (['br', 'gzip'] as const).find((option) => accepted.includes(option)) : undefined;
    let content = body;
    if (encoding) {
      const key = `${encoding} ${name}`;
      content = packed.get(key) ?? PACK[encoding](body);
      packed.set(key, content);
    }
    response.writeHead(200, {
      'content-type': TYPES[kind] ?? 'application/octet-stream',
      'content-length': content.length,
      ...(encoding ? { 'content-encoding': encoding } : {}),
      vary: 'accept-encoding',
      'x-content-type-options': 'nosniff',
      // Names in /assets/ change with their content, so browsers may keep those files for good.
      'cache-control': name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  };
}
