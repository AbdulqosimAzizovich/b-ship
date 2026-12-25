import { BEAT_SECONDS, SOCKET_PATH, type ClientMessage, type ServerMessage } from './protocol';

/** The server answers a call and every message at once. Waiting longer than this means the line is dead. */
const ANSWER_LIMIT = 8_000;
/** Longest silence when nothing was asked. The server beats more than twice within it. */
const SILENCE_LIMIT = BEAT_SECONDS * 2_500;
/** What was said on one line is known at the end of another after this long. */
const SPREAD_TIME = 2_000;
const RETRY_FIRST = 500;
const RETRY_LONGEST = 5_000;

interface Handlers {
  /** First words on every fresh line. */
  greeting: () => ClientMessage;
  message: (message: ServerMessage) => void;
  /** The line is down. Return true to keep calling back. */
  down: () => boolean;
  /** Whether a fresh report of the whole room would go unnoticed right now. */
  quiet: () => boolean;
}

const openLine = () => {
  const { protocol, host } = window.location;
  return new WebSocket(`${protocol === 'https:' ? 'wss' : 'ws'}://${host}${SOCKET_PATH}`);
};

/** A line to the server that notices when it goes dead and calls back until it is told to stop. */
export class Connection {
  private socket: WebSocket | null = null;
  /** The line to follow this one, which the host will cut before long. */
  private next: WebSocket | null = null;
  /** The line before this one. Without either the player would look absent, so it stays until this one is answered. */
  private former: WebSocket | null = null;
  private failures = 0;
  /** When the line counts as dead unless something is heard before. */
  private deadline = 0;
  /** When something was last said. */
  private spoke = 0;
  private retry: number | undefined;
  private watch: number | undefined;

  constructor(private readonly handlers: Handlers) {
    window.addEventListener('online', this.hurry);
    window.addEventListener('pagehide', this.pause);
    window.addEventListener('pageshow', this.hurry);
    this.dial();
  }

  /** Returns false, without sending, while the line is down. */
  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    this.spoke = Date.now();
    this.deadline = Math.min(this.deadline, this.spoke + ANSWER_LIMIT);
    return true;
  }

  close(): void {
    window.removeEventListener('online', this.hurry);
    window.removeEventListener('pagehide', this.pause);
    window.removeEventListener('pageshow', this.hurry);
    clearTimeout(this.retry);
    this.hangUp();
  }

  private dial(): void {
    const socket = openLine();
    socket.onopen = () => this.send(this.handlers.greeting());
    this.use(socket);
  }

  private use(socket: WebSocket): void {
    this.socket = socket;
    this.deadline = Date.now() + ANSWER_LIMIT;
    socket.onmessage = ({ data }) => {
      this.deadline = Date.now() + SILENCE_LIMIT;
      this.failures = 0;
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type !== 'beat') this.former?.close();
      else if (message.renew) this.prepare();
      this.handlers.message(message);
    };
    socket.onclose = () => this.drop();
    // A pulled cable or a sleeping laptop closes nothing, so silence is measured here.
    this.watch = window.setInterval(() => (Date.now() > this.deadline ? this.drop() : this.change()), 1_000);
  }

  /** Opens the next line while this one is still up. Asked a second time, it no longer waits for a quiet moment. */
  private prepare(): void {
    if (this.next) return this.change(true);
    const next = openLine();
    this.next = next;
    next.onopen = () => this.change();
    next.onclose = () => {
      if (this.next === next) this.next = null;
    };
  }

  /** Changes to the next line, if it is up, at a moment when nobody will notice. */
  private change(isUrgent = false): void {
    const { next } = this;
    if (next?.readyState !== WebSocket.OPEN) return;
    if (!isUrgent && (Date.now() < this.spoke + SPREAD_TIME || !this.handlers.quiet())) return;
    this.former = this.release();
    this.next = null;
    this.use(next);
    this.send(this.handlers.greeting());
  }

  /** Stops listening to the line in use without closing it. */
  private release(): WebSocket | null {
    clearInterval(this.watch);
    const { socket } = this;
    this.socket = null;
    if (socket) socket.onopen = socket.onmessage = socket.onclose = null;
    return socket;
  }

  private hangUp(): void {
    for (const line of [this.release(), this.next, this.former]) line?.close();
    this.next = null;
  }

  private drop(): void {
    if (this.next?.readyState === WebSocket.OPEN) return this.change(true);
    if (!this.pause()) return;
    this.retry = window.setTimeout(() => this.dial(), Math.min(RETRY_LONGEST, RETRY_FIRST * 2 ** this.failures++));
  }

  /**
   * Hangs up for the time being, and tells whether it is worth calling back. Also done when the player goes to
   * another page: the browser may keep this one for its Back button, line and all, and they would look present.
   */
  private readonly pause = (): boolean => {
    this.hangUp();
    const goesOn = this.handlers.down();
    if (!goesOn) this.close();
    return goesOn;
  };

  /** The device is back on a network, or the player back on the page, so there is no point in waiting any longer. */
  private readonly hurry = () => {
    if (this.socket) return;
    clearTimeout(this.retry);
    this.dial();
  };
}
