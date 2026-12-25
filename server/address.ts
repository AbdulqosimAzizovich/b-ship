import { createSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';

/**
 * This computer's address on the network it reaches the world through, or null when it is offline.
 * Connecting a UDP socket sends nothing. It only makes the system choose a route, which skips
 * the addresses of virtual machines and other adapters nobody else can reach.
 */
export async function networkAddress(): Promise<string | null> {
  const routed = await new Promise<string | null>((resolve) => {
    const socket = createSocket('udp4');
    const finish = (address: string | null) => {
      socket.close();
      resolve(address);
    };
    socket.once('error', () => finish(null));
    socket.connect(53, '192.0.2.1', () => finish(socket.address().address));
  });
  if (routed && routed !== '0.0.0.0') return routed;
  const others = Object.values(networkInterfaces()).flatMap((list) => list ?? []);
  return others.find(({ family, internal }) => family === 'IPv4' && !internal)?.address ?? null;
}
