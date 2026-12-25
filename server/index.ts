import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { SOCKET_PATH } from '../src/online/protocol';
import { networkAddress } from './address';
import { attachRooms } from './sockets';
import { serveFolder } from './static';

/* The built game and the referee for online matches, on one port. */

const site = fileURLToPath(new URL('../dist', import.meta.url));
if (!existsSync(site)) {
  console.error('The game is not built yet. Run "npm run build" first.');
  process.exit(1);
}

const port = Number(process.env.PORT) || 3000;
let origins: string[] = [];

const server = createServer(serveFolder(site));
attachRooms(server, { origins: () => origins });
server.on('upgrade', (request, socket) => {
  if (request.url?.split('?')[0] !== SOCKET_PATH) socket.destroy();
});
server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Set the PORT variable to choose another one.`
      : `The server could not start: ${error.message}`,
  );
  process.exit(1);
});
server.listen(port, async () => {
  const address = await networkAddress();
  if (address) origins = [`http://${address}:${port}`];
  console.log(`\nBATTLESHIP is running.\n\n  On this computer:    http://localhost:${port}`);
  if (address) console.log(`  On the same network: ${origins[0]}`);
  console.log('\nPress Ctrl+C to stop.\n');
});
