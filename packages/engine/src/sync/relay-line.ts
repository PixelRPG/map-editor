import { NO_ROOM_CODE, OTHER_LEFT_CODE } from './close-codes.ts'
import { type HostWord, readRelayWord, STILL_HERE_MS } from './relay-protocol.ts'
import { type FrameSocket, SignallingLine } from './signalling-line.ts'
import type { PeerRole, SignallingTransport } from './types.ts'
import { withTimeout } from './with-timeout.ts'

/** Longer than on a local network: the relay is behind DNS, TLS and many hops. */
export const RELAY_CONNECT_TIMEOUT_MS = 10_000

/** A placeholder: no public relay is running. Whoever runs one says so in `relayUrl`. */
export const DEFAULT_RELAY_URL = 'wss://signalling.pixelrpg.example'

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

/** `readyState` of a socket that goes shut. Its `close` event comes later. */
const CLOSING = 2

/** The part of the W3C `WebSocket` that is used, as the package `ws` has it too. */
export interface LineSocket {
  readonly readyState?: number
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

/**
 * Take a guest's seat in the room, as a `SignallingTransport`. Rejects when the
 * relay cannot be reached within `timeoutMs`. That there is no such room shows
 * in the code the relay then closes with (`joinProblemOf`).
 *
 * The host uses {@link openRelayRoom}.
 */
export async function connectRelay(
  address: RelayAddress,
  timeoutMs: number = RELAY_CONNECT_TIMEOUT_MS,
): Promise<SignallingTransport> {
  const { relayUrl, socketFactory } = address
  const url = urlOf(address, 'joiner')
  return openLineSocket(url, { socketFactory, timeoutMs, name: relayUrl }, (socket) => new SignallingLine(socket))
}

interface SocketOpening {
  /** Defaults to `globalThis.WebSocket`. */
  readonly socketFactory?: LineSocketFactory
  readonly timeoutMs: number
  /** Stands in the error in place of the address, when that says too much. */
  readonly name?: string
}

/** Open a socket and hear on `lineOn(socket)` what comes over it. Rejects when it does not open in time. */
export async function openLineSocket<Line extends { frame(text: string): void; cut(code: number): void }>(
  url: string,
  { socketFactory, timeoutMs, name = url }: SocketOpening,
  lineOn: (socket: FrameSocket) => Line,
): Promise<Line> {
  const socket = new (resolveSocketFactory(socketFactory))(url)
  const line = lineOn(whileOpen(socket))
  // From the first moment: a frame can come right behind the handshake.
  listen(socket, { frame: (text) => line.frame(text), cut: (code) => line.cut(code) })
  await whenOpen(socket, name, timeoutMs)
  return line
}

/** A browser drops what is said to a socket that goes shut, and complains in its console each time. */
const whileOpen = (socket: LineSocket): FrameSocket => ({
  send(frame) {
    if ((socket.readyState ?? 0) < CLOSING) socket.send(frame)
  },
  close: (code, reason) => socket.close(code, reason),
})

const urlOf = ({ relayUrl, roomId }: RelayAddress, role: PeerRole): string =>
  `${relayUrl.replace(/\/$/, '')}/room/${encodeURIComponent(roomId)}?role=${role}`

function listen(socket: LineSocket, on: { frame: (text: string) => void; cut: (code: number) => void }): void {
  socket.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') on.frame(data)
  })
  socket.addEventListener('close', ({ code = 1006 }) => on.cut(code))
}

/** Rejects when it does not open, and has closed it then. */
async function whenOpen(socket: LineSocket, name: string, timeoutMs: number): Promise<void> {
  const isOpen = new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve())
    socket.addEventListener('error', ({ message }) => reject(new Error(message || `${name} does not answer`)))
    socket.addEventListener('close', ({ code = 1006 }) => reject(new Error(`${name} hung up (code ${code})`)))
  })
  try {
    // The code is no business of a log.
    await withTimeout('line socket connect', timeoutMs, isOpen, name)
  } catch (err) {
    hangUp(socket)
    throw err
  }
}

function hangUp(socket: LineSocket): void {
  try {
    socket.close(1000, 'closed-by-host')
  } catch {
    /* closed already */
  }
}

export interface RelayRoomOptions extends RelayAddress {
  /** Somebody is at the door, with a line of their own from here on. */
  onPeerConnected: (transport: SignallingTransport) => void
  /** The relay is out of reach (`false`), so nobody can come in, or it is back. */
  onReachable?: (reachable: boolean) => void
}

export interface RelayRoom {
  /** Nobody comes in any more. Who is in keeps the line until they go. */
  close(): void
}

/**
 * Keep a room open at the relay until it is closed. Rejects when the relay
 * cannot be reached at first; later on it is tried again and again.
 *
 * The relay clears away a room in which nothing happens. It is opened anew
 * under the same code then, as after a line that broke.
 */
export async function openRelayRoom(opts: RelayRoomOptions, timeoutMs?: number): Promise<RelayRoom> {
  const room = new HostedRoom(opts, timeoutMs)
  await room.open()
  return room
}

/** The host's line to the relay, and in it one for each guest. */
class HostLine {
  private readonly guests = new Map<number, SignallingLine>()
  /** The relay takes quiet for gone, and all are quiet once they are connected. */
  private readonly stillHere = setInterval(() => {
    if (this.guests.size > 0) this.say({ type: 'here' })
  }, STILL_HERE_MS)

  constructor(
    private readonly socket: LineSocket,
    /** Takes them, or says no. */
    private readonly onGuest: (line: SignallingLine) => boolean,
    private readonly onEmpty: () => void,
  ) {}

  get isEmpty(): boolean {
    return this.guests.size === 0
  }

  frame(text: string): void {
    const word = readRelayWord(text)
    if (!word) return
    if ('message' in word) this.guests.get(word.guest)?.frame(JSON.stringify(word.message))
    else if (word.event === 'came') this.came(word.guest)
    else this.gone(word.guest)
  }

  /** The relay is gone, and with it every line; who is connected goes on without. */
  cut(code: number): void {
    clearInterval(this.stillHere)
    const guests = [...this.guests.values()]
    this.guests.clear()
    for (const line of guests) line.cut(code)
  }

  hangUp(): void {
    hangUp(this.socket)
  }

  private came(guest: number): void {
    const line = new SignallingLine({
      send: (frame) => this.say({ guest, message: JSON.parse(frame) }),
      close: (code) => {
        this.say({ guest, close: code })
        this.forget(guest)
      },
    })
    this.guests.set(guest, line)
    if (!this.onGuest(line)) line.close(NO_ROOM_CODE)
  }

  private gone(guest: number): void {
    const line = this.guests.get(guest)
    this.forget(guest)
    line?.cut(OTHER_LEFT_CODE)
  }

  private forget(guest: number): void {
    if (this.guests.delete(guest) && this.isEmpty) this.onEmpty()
  }

  private say(word: HostWord): void {
    try {
      this.socket.send(JSON.stringify(word))
    } catch {
      /* closed; its event ends this */
    }
  }
}

class HostedRoom implements RelayRoom {
  private over = false
  private isReachable = true
  private tries = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private line: HostLine | null = null

  constructor(
    private readonly opts: RelayRoomOptions,
    private readonly timeoutMs = RELAY_CONNECT_TIMEOUT_MS,
  ) {}

  async open(): Promise<void> {
    const socket = new (resolveSocketFactory(this.opts.socketFactory))(urlOf(this.opts, 'host'))
    const line = new HostLine(
      socket,
      (guest) => this.letIn(guest),
      () => this.endWhenEmpty(),
    )
    let isOpen = false
    let settled: ReturnType<typeof setTimeout> | null = null
    listen(socket, {
      frame: (text) => line.frame(text),
      cut: (code) => {
        line.cut(code)
        if (!isOpen) return
        // Turned away: the relay is full, has enough of us, or still believes in our line of before.
        if (settled !== null) this.reached(false)
        if (settled !== null) clearTimeout(settled)
        if (this.line === line) this.line = null
        this.reopen()
      },
    })
    socket.addEventListener('open', () => {
      isOpen = true
      this.line = line
      settled = setTimeout(() => {
        settled = null
        this.tries = 0
        this.reached(true)
      }, SETTLED_MS)
    })
    await whenOpen(socket, this.opts.relayUrl, this.timeoutMs)
    this.endWhenEmpty()
  }

  close(): void {
    this.over = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.endWhenEmpty()
  }

  private letIn(guest: SignallingLine): boolean {
    if (this.over) return false
    this.opts.onPeerConnected(guest)
    return true
  }

  /** The line stays for those who are in: its end is how they notice at once that we are gone. */
  private endWhenEmpty(): void {
    if (this.over && this.line?.isEmpty) this.line.hangUp()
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
