import type { Server } from 'node:http';
import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

/** Runs the online referee inside the development server too, so online play works there as well. */
const referee = (): Plugin => ({
  name: 'referee',
  apply: 'serve',
  configureServer(vite) {
    const server = vite.httpServer as Server | null;
    server?.once('listening', async () => {
      const { attachRooms } = (await vite.ssrLoadModule('/server/sockets.ts')) as typeof import('./server/sockets');
      attachRooms(server, { origins: () => (vite.resolvedUrls?.network ?? []).map((url) => new URL(url).origin) });
    });
  },
});

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss(), referee()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    // The server build needs none of the browser's files. One entry is for a computer of one's own, one for Vercel.
    copyPublicDir: !isSsrBuild,
    ...(isSsrBuild ? { rolldownOptions: { input: ['server/index.ts', 'server/vercel.ts'] } } : {}),
    // three.js is one large module and only loads with the lazy 3D scene.
    chunkSizeWarningLimit: 1100,
  },
  test: { environment: 'node', include: ['{src,server}/**/*.test.ts'] },
}));
