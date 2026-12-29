import { SignallingLine } from './signalling-line.ts'
import type { PeerRole, SignallingTransport } from './types.ts'
import { withTimeout } from './with-timeout.ts'

/** Longer than on a local network: the relay is behind DNS, TLS and many hops. */
export const RELAY_CONNECT_TIMEOUT_MS = 10_000

/** A placeholder: no public relay is running. Whoever runs one says so in `relayUrl`. */
export const DEFAULT_RELAY_URL = 'wss://signalling.pixelrpg.example'

/**
 * What a guest says until the host answers. A relay passes on what comes while
 * both are there and nothing else, so an offer the host sent before would be
 * lost; the host makes it when somebody knocks.
 */
const KNOCK = '{"type":"knock"}'
const KNOCK_EVERY_MS = 1_000

/** Between two tries to have the room open again, longer each time. */
const RETRY_MS = 500
const MAX_RETRY_MS = 30_000
/** A relay that turns us away does so at once. A line that lives this long is a room. */
const SETTLED_MS = 1_000

interface SocketEvents {
  open: unknown
  message: { data?: unknown }
  close: { code?: number }
  error: { message?: string }
}

/** The part of the W3C `WebSocket` that is used, as the package `ws` has it too. */
export interface LineSocket {
  send(data: string): void
  close(code?: number, reason?: string): void
  addEventListener<K extends keyof SocketEvents>(type: K, listener: (event: SocketEvents[K]) => void): void
}

export type LineSocketFactory = new (url: string) => LineSocket

export interface RelayAddress {
  relayUrl: string
  /** The code of the room. */
  roomId: string
  /** Defaults to `globalThis.WebSocket`. */
  socketFactory?: LineSocketFactory
}

export interface RelayConnectOptions extends RelayAddress {
  /** Role this peer plays in the room — host issues the offer, joiner answers. */
  role: PeerRole
}

/**
 * Take a seat in the room, as a `SignallingTransport`. Rejects when the relay
 * cannot be reached within `timeoutMs`. That there is no such room, or nobody
 * more fits in, shows in the code the relay then closes with (`joinProblemOf`).
 *
 * A host uses {@link openRelayRoom}, which waits for the guests.
 */
export async function connectRelay(
  opts: RelayConnectOptions,
  timeoutMs: number = RELAY_CONNECT_TIMEOUT_MS,
): Promise<SignallingTransport> {
  const { line, socket } = await dial(opts, timeoutMs)
  if (opts.role === 'joiner') knock(socket)
  return line
}

async function dial(
  { relayUrl, roomId, role, socketFactory }: RelayConnectOptions,
  timeoutMs: number,
): Promise<{ line: SignallingLine; socket: LineSocket }> {
  const url = `${relayUrl.replace(/\/$/, '')}/room/${encodeURIComponent(roomId)}?role=${role}`
  const socket = new (resolveSocketFactory(socketFactory))(url)
  const line = new SignallingLine(socket)
  // From the first moment: a frame can come right behind the handshake.
  socket.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') line.frame(data)
  })
  const isOpen = new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve())
    socket.addEventListener('error', ({ message }) => reject(new Error(message || 'the relay does not answer')))
    socket.addEventListener('close', ({ code = 1006 }) => {
      reject(new Error(`the relay hung up (code ${code})`))
      line.cut(code)
    })
  })
  try {
    // The code is no business of a log.
    await withTimeout('relay signalling connect', timeoutMs, isOpen, relayUrl)
  } catch (err) {
    line.close()
    throw err
  }
  return { line, socket }
}

/** Again and again until the host says something: it may be opening its room anew in this moment. */
function knock(socket: LineSocket): void {
  const say = () => {
    try {
      socket.send(KNOCK)
    } catch {
      /* closed; its event ends this */
    }
  }
  const timer = setInterval(say, KNOCK_EVERY_MS)
  for (const type of ['message', 'close', 'error'] as const) socket.addEventListener(type, () => clearInterval(timer))
  say()
}

function isKnock(data: unknown): boolean {
  // Short, so that nothing else is read twice.
  if (typeof data !== 'string' || data.length > 100) return false
  try {
    return (JSON.parse(data) as { type?: unknown } | null)?.type === 'knock'
  } catch {
    return false
  }
}

export interface RelayRoomOptions extends RelayAddress {
  /** Somebody is at the door. Closing the line opens the room for the next one. */
  onPeerConnected: (transport: SignallingTransport) => void
  /** The relay is out of reach (`false`), so nobody can come in, or it is back. */
  onReachable?: (reachable: boolean) => void
}

export interface RelayRoom {
  close(): void
}

/**
 * Keep a room open at the relay until it is closed. Rejects when the relay
 * cannot be reached at first; later on it is tried again and again.
 *
 * A room at the relay is for one pair and ends with it, and the relay clears
 * away one in which nothing happens. In both cases it is opened anew under the
 * same code.
 */
export async function openRelayRoom(opts: RelayRoomOptions, timeoutMs?: number): Promise<RelayRoom> {
  const room = new WaitingRoom(opts, timeoutMs)
  await room.open()
  return room
}

class WaitingRoom implements RelayRoom {
  private over = false
  private isReachable = true
  private tries = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  /** The line nobody has knocked on so far. */
  private free: SignallingLine | null = null

  constructor(
    private readonly opts: RelayRoomOptions,
    private readonly timeoutMs = RELAY_CONNECT_TIMEOUT_MS,
  ) {}

  async open(): Promise<void> {
    const { line, socket } = await dial({ ...this.opts, role: 'host' }, this.timeoutMs)
    if (this.over) {
      line.close()
      return
    }
    this.free = line
    let isSettled = false
    const settle = () => {
      isSettled = true
      clearTimeout(timer)
      this.tries = 0
      this.reached(true)
    }
    const timer = setTimeout(settle, SETTLED_MS)
    socket.addEventListener('message', ({ data }) => {
      // A guest knocks more than once.
      if (this.free !== line || !isKnock(data)) return
      this.free = null
      settle()
      this.opts.onPeerConnected(line)
    })
    // Whoever closed it, we or they: nobody else can knock before there is a new one.
    socket.addEventListener('close', () => {
      clearTimeout(timer)
      if (this.free === line) this.free = null
      // Turned away: the relay is full, has enough of us, or still believes in our line of before.
      if (!isSettled) this.reached(false)
      this.reopen()
    })
  }

  close(): void {
    this.over = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.free?.close()
    this.free = null
  }

  private reopen(): void {
    if (this.over || this.timer !== null) return
    // At once behind a room that was one: until then nobody is found under the code.
    const delay = this.tries === 0 ? 0 : Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** (this.tries - 1))
    this.tries++
    this.timer = setTimeout(() => {
      this.timer = null
      this.open().catch(() => {
        this.reached(false)
        this.reopen()
      })
    }, delay)
  }

  private reached(reachable: boolean): void {
    if (this.over || this.isReachable === reachable) return
    this.isReachable = reachable
    this.opts.onReachable?.(reachable)
  }
}

function resolveSocketFactory(injected?: LineSocketFactory): LineSocketFactory {
  const factory = injected ?? (globalThis as { WebSocket?: unknown }).WebSocket
  if (!factory) throw new Error('relay line: no WebSocket here, pass `socketFactory`')
  return factory as LineSocketFactory
}
