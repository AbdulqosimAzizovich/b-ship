import { BEAT_SECONDS, SOCKET_PATH, type ClientMessage, type ServerMessage } from './protocol';

/** The server answers a call and every message at once. Waiting longer than this means the line is dead. */
const ANSWER_LIMIT = 8_000;
/** Longest silence when nothing was asked. The server beats more than twice within it. */
const SILENCE_LIMIT = BEAT_SECONDS * 2_500;
const RETRY_FIRST = 500;
const RETRY_LONGEST = 5_000;

interface Handlers {
  /** First words on every fresh line. */
  greeting: () => ClientMessage;
  message: (message: ServerMessage) => void;
  /** The line is down. Return true to keep calling back. */
  down: () => boolean;
}

/** A line to the server that notices when it goes dead and calls back until it is told to stop. */
export class Connection {
  private socket: WebSocket | null = null;
  private failures = 0;
  /** When the line counts as dead unless something is heard before. */
  private deadline = 0;
  private retry: number | undefined;
  private watch: number | undefined;

  constructor(private readonly handlers: Handlers) {
    window.addEventListener('online', this.hurry);
    this.dial();
  }

  /** Returns false, without sending, while the line is down. */
  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    this.deadline = Math.min(this.deadline, Date.now() + ANSWER_LIMIT);
    return true;
  }

  close(): void {
    window.removeEventListener('online', this.hurry);
    clearTimeout(this.retry);
    this.hangUp();
  }

  private dial(): void {
    const { protocol, host } = window.location;
    const socket = new WebSocket(`${protocol === 'https:' ? 'wss' : 'ws'}://${host}${SOCKET_PATH}`);
    this.socket = socket;
    this.deadline = Date.now() + ANSWER_LIMIT;
    socket.onopen = () => this.send(this.handlers.greeting());
    socket.onmessage = ({ data }) => {
      this.deadline = Date.now() + SILENCE_LIMIT;
      this.failures = 0;
      this.handlers.message(JSON.parse(String(data)) as ServerMessage);
    };
    socket.onclose = () => this.drop();
    // A pulled cable or a sleeping laptop closes nothing, so silence is measured here.
    this.watch = window.setInterval(() => {
      if (Date.now() > this.deadline) this.drop();
    }, 1_000);
  }

  private hangUp(): void {
    clearInterval(this.watch);
    const { socket } = this;
    this.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
  }

  private drop(): void {
    this.hangUp();
    if (!this.handlers.down()) return this.close();
    this.retry = window.setTimeout(() => this.dial(), Math.min(RETRY_LONGEST, RETRY_FIRST * 2 ** this.failures++));
  }

  /** The device is back on a network, so there is no point in waiting out the pause. */
  private readonly hurry = () => {
    if (this.socket) return;
    clearTimeout(this.retry);
    this.dial();
  };
}
