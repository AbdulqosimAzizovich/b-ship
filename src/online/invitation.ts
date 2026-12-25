/** Addresses only the computer itself can open. */
const isOwn = (host: string) => host === 'localhost' || host === '[::1]' || host.startsWith('127.');
/** Addresses that exist inside one home or office network only. */
const isNearby = (host: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.endsWith('.local');

export interface Invitation {
  readonly url: string;
  /** The guest has to be on the same network. */
  readonly nearby: boolean;
}

/** The link to send to an opponent, or null when nobody else could open this page. */
export function invitationTo(code: string, page: URL | Location, origins: readonly string[]): Invitation | null {
  const origin = isOwn(page.hostname) ? origins[0] : page.origin;
  return origin ? { url: `${origin}/#/join/${code}`, nearby: isNearby(new URL(origin).hostname) } : null;
}
