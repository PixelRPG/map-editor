import {
  InboundLimit,
  type InboundLimits,
  LINE_BUSY_CODE,
  NO_ROOM_CODE,
  readHostWord,
  TOO_MANY_TRIES_CODE,
} from '@pixelrpg/engine/relay'
import { type WebSocket, WebSocketServer } from 'ws'

import { type AddressLimitOptions, AddressLimits } from './address-limits.ts'
import { type LogLevel, logEvent, roomLabel } from './event-log.ts'
import {
  type ConnectionRequest,
  extractAddress,
  extractUrl,
  type ParsedPath,
  parsePath,
  readMessage,
} from './request-routing.ts'
import { type Refusal, RoomManager } from './room-manager.ts'
import type { SignallingPeer } from './types.ts'

/**
 * Periodic sweep cadence — runs the idle-room reaper. The sweep
 * itself is O(rooms) and only walks the in-memory Map, so 30 s is
 * generous; matched against the room idle window so a dead room
 * is gone at most ~5 m 30 s after its last activity.
 */
const SWEEP_INTERVAL_MS = 30 * 1000

const MAX_FRAME_LENGTH = 64 * 1024

interface SeatLimits extends InboundLimits {
  /** All that one connection may say. */
  readonly charactersInAll: number
}

/** A description of a connection has some thousand characters, a candidate some hundred, and there are a few dozen. */
const GUEST_LIMITS: SeatLimits = {
  messageLength: MAX_FRAME_LENGTH,
  messagesPerSecond: 20,
  charactersPerSecond: 64 * 1024,
  charactersInAll: 1024 * 1024,
}
/** A host says the same to every guest, and they like to come all at once. Its line lasts for an evening. */
const HOST_LIMITS: SeatLimits = {
  messageLength: MAX_FRAME_LENGTH,
  messagesPerSecond: 80,
  charactersPerSecond: 256 * 1024,
  charactersInAll: 8 * 1024 * 1024,
}

const TOO_BIG_CODE = 1009
const CODE_OF: Record<Refusal, number> = {
  'slot-taken': 1008,
  'no-room': NO_ROOM_CODE,
  full: LINE_BUSY_CODE,
  'too-many-rooms': LINE_BUSY_CODE,
}

export interface ServerOptions {
  host: string
  port: number
  log?: LogLevel
  /** All connections come through a proxy of ours, which says in `X-Forwarded-For` for whom. */
  behindProxy?: boolean
  limits?: AddressLimitOptions & { maxRooms?: number }
}

/** What the connections of one server share. */
interface Relay {
  readonly rooms: RoomManager
  readonly addresses: AddressLimits
  readonly logLevel: LogLevel
  readonly behindProxy: boolean
}

export interface ServerHandle {
  readonly address: { host: string; port: number }
  close(): Promise<void>
}

/**
 * Boot the signalling-server: bind a `WebSocketServer` to
 * `(host, port)`, wire each upgrade to a {@link RoomManager} entry
 * keyed by the URL's `/room/<roomid>` segment + `?role=` query.
 *
 * Returns a handle the caller can use to stop it. The implementation
 * is intentionally stateless beyond the room map — restarting the
 * process is the recovery story for any failure mode.
 */
export async function startServer(opts: ServerOptions): Promise<ServerHandle> {
  const logLevel = opts.log ?? 'info'
  const rooms = new RoomManager({ maxRooms: opts.limits?.maxRooms, log: (event) => logEvent(event, logLevel) })
  const addresses = new AddressLimits(opts.limits)
  const relay: Relay = { rooms, addresses, logLevel, behindProxy: opts.behindProxy ?? false }

  const wss = new WebSocketServer({
    host: opts.host,
    port: opts.port,
    maxPayload: MAX_FRAME_LENGTH,
    verifyClient: (info, cb) => {
      const decision = parsePath(info.req.url ?? '')
      if (decision.ok) {
        cb(true)
      } else {
        cb(false, 400, decision.reason)
      }
    },
  })

  await new Promise<void>((resolve, reject) => {
    wss.once('listening', resolve)
    wss.once('error', reject)
  })

  wss.on('connection', (ws: WebSocket, req: ConnectionRequest) => acceptConnection(relay, ws, req))

  // The sweep must not keep the loop alive on Node, and on GJS it is recorded
  // only — GLib owns the loop and g_source_unref would destroy the source.
  // Both are true of the handle gjsify hands back (#1950), so no cast.
  const sweep = setInterval(() => {
    rooms.sweep()
    addresses.sweep()
  }, SWEEP_INTERVAL_MS)
  sweep.unref()

  return {
    address: { host: opts.host, port: opts.port },
    async close() {
      clearInterval(sweep)
      for (const client of wss.clients) client.close(1001, 'relay-stops')
      await new Promise<void>((resolve) => wss.close(() => resolve()))
    },
  }
}

/** Seat one upgraded socket in its room and relay its frames until it closes. */
function acceptConnection(relay: Relay, ws: WebSocket, req: ConnectionRequest): void {
  // One that breaks closes too; without a listener Node would end the process.
  ws.on('error', () => {})
  const parsed = parsePath(extractUrl(req))
  if (!parsed.ok) {
    // verifyClient should have rejected — defensive close.
    ws.close(1008, parsed.reason)
    return
  }
  const address = extractAddress(req, relay.behindProxy)
  if (!relay.addresses.enter(address)) {
    ws.close(TOO_MANY_TRIES_CODE, 'too-many-connections')
    return
  }
  ws.on('close', () => relay.addresses.left(address))
  if (parsed.role === 'joiner' && !relay.addresses.mayTry(address)) {
    ws.close(TOO_MANY_TRIES_CODE, 'too-many-tries')
    return
  }
  const refusal = takeSeat(relay, ws, parsed)
  if (refusal === 'no-room') relay.addresses.missed(address)
}

/** What somebody with a seat can do. `say` answers whether it was anything to pass on. */
interface Seat {
  say(frame: string): boolean
  leave(): void
}

function seatOf(rooms: RoomManager, peer: SignallingPeer, { roomId, role }: ParsedPath): Seat | Refusal {
  const room = role === 'host' ? rooms.open(roomId, peer) : rooms.find(roomId)
  if (typeof room === 'string') return room
  if (role === 'host') {
    return {
      say: (frame) => {
        const word = readHostWord(frame)
        return word !== null && room.fromHost(word)
      },
      leave: () => rooms.end(room),
    }
  }
  const guest = room.enter(peer)
  return {
    say: (frame) => {
      const message = readMessage(frame)
      if (message) room.fromGuest(guest, message)
      return message !== null
    },
    leave: () => room.guestLeft(guest),
  }
}

/** Relays from here on, or hangs up and tells why. */
function takeSeat({ rooms, logLevel }: Relay, ws: WebSocket, at: ParsedPath): Refusal | null {
  const peer = makePeer(ws)
  const seat = seatOf(rooms, peer, at)
  if (typeof seat === 'string') {
    ws.close(CODE_OF[seat], seat)
    return seat
  }
  const limits = at.role === 'host' ? HOST_LIMITS : GUEST_LIMITS
  const limit = new InboundLimit(limits)
  let left = limits.charactersInAll

  ws.on('message', (raw, isBinary) => {
    // What was on its way when we hung up. And the protocol is text-only.
    if (peer.isClosed || isBinary) return
    const frame = raw.toString()
    left -= frame.length
    if (frame.length > limits.messageLength) return peer.close(TOO_BIG_CODE, 'too-big')
    if (left < 0 || !limit.lets(frame.length)) return peer.close(TOO_MANY_TRIES_CODE, 'too-much')
    if (!seat.say(frame) && logLevel === 'debug') {
      console.warn(`[signalling] dropped a frame from ${roomLabel(at.roomId)}/${at.role}`)
    }
  })
  ws.on('close', () => seat.leave())
  return null
}

function makePeer(ws: WebSocket): SignallingPeer & { readonly isClosed: boolean } {
  let isClosed = false
  return {
    get isClosed() {
      return isClosed
    },
    send(frame) {
      if (!isClosed) ws.send(frame)
    },
    close(code = 1000, reason = 'closed-by-relay') {
      isClosed = true
      ws.close(code, reason)
    },
  }
}
