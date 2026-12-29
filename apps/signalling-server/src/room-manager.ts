import { OTHER_LEFT_CODE } from '@pixelrpg/engine/relay'
import type { PeerRole, SignallingPeer } from './types.ts'

/** Default idle window before a room with at least one connected peer is reaped. */
const DEFAULT_ROOM_IDLE_MS = 5 * 60 * 1000
/** Far more than play at once today, and a bound for the memory of the process. */
const DEFAULT_MAX_ROOMS = 1000

/**
 * One signalling room — at most one host + one joiner, opened by the host.
 * When one of them goes the room is over: the other one is hung up on, and
 * the next host with this id gets a new room.
 */
interface Room {
  roomId: string
  host: SignallingPeer | null
  joiner: SignallingPeer | null
  lastActivity: number
  isOver: boolean
}

export interface RoomManagerOptions {
  /** Idle window before a half-occupied room is reaped. Default 5 minutes. */
  idleMs?: number
  /** Rooms at the same time. Default 1000. */
  maxRooms?: number
  /** Used by the periodic sweep — overridable for tests. */
  now?: () => number
  /** Diagnostics hook (defaults to no-op). */
  log?: (event: RoomEvent) => void
}

/** Why somebody gets no seat. */
export type Refusal = 'slot-taken' | 'no-room' | 'too-many-rooms'

export type RoomEvent =
  | { kind: 'joined'; roomId: string; role: PeerRole }
  | { kind: 'left'; roomId: string; role: PeerRole; reason: 'disconnect' | 'replaced' | 'closed' }
  | { kind: 'message'; roomId: string; from: PeerRole; to: PeerRole; type: string }
  | { kind: 'rejected'; roomId: string; role: PeerRole; reason: Refusal }
  | { kind: 'reaped'; roomId: string; reason: 'idle' | 'empty' }

/**
 * Stateful router. Owns one entry per active `roomId`, fans
 * peer-to-peer messages, and reaps idle rooms via {@link sweep}.
 *
 * Two design choices worth being explicit about:
 *
 *  - **At most one host + one joiner per room.** The PixelRPG v1
 *    pair-editing flow is point-to-point. A second connection
 *    attempt with an already-taken role is rejected (the new peer
 *    is asked to close) rather than silently replacing the old
 *    peer — that would strand the original host mid-edit.
 *
 *  - **Messages never echo to the sender.** A signalling server
 *    that forwarded a peer's own message back to it is a foot-gun
 *    (clients would parse their own ICE candidates). The router
 *    drops self-targeted forwards on the floor.
 */
export class RoomManager {
  private rooms = new Map<string, Room>()
  private readonly idleMs: number
  private readonly maxRooms: number
  private readonly now: () => number
  private readonly log: (event: RoomEvent) => void

  constructor(opts: RoomManagerOptions = {}) {
    this.idleMs = opts.idleMs ?? DEFAULT_ROOM_IDLE_MS
    this.maxRooms = opts.maxRooms ?? DEFAULT_MAX_ROOMS
    this.now = opts.now ?? Date.now
    this.log = opts.log ?? (() => {})
  }

  get size(): number {
    return this.rooms.size
  }

  /** Why (`roomId`, `role`) would get no seat now, `null` when it would. */
  refusalOf(roomId: string, role: PeerRole): Refusal | null {
    const room = this.liveRoom(roomId)
    if (room) return room[role] === null ? null : 'slot-taken'
    if (role === 'joiner') return 'no-room'
    return this.rooms.has(roomId) || this.rooms.size < this.maxRooms ? null : 'too-many-rooms'
  }

  /**
   * Register a connecting peer under (`roomId`, `role`). Returns
   * `true` on success; `false` when there is no seat for it
   * ({@link refusalOf}; the caller closes the new peer's socket).
   */
  join(roomId: string, role: PeerRole, peer: SignallingPeer): boolean {
    const reason = this.refusalOf(roomId, role)
    if (reason) {
      this.log({ kind: 'rejected', roomId, role, reason })
      return false
    }
    const room = this.liveRoom(roomId) ?? this.createRoom(roomId)
    room[role] = peer
    room.lastActivity = this.now()
    this.log({ kind: 'joined', roomId, role })
    return true
  }

  /**
   * Drop the peer for (`roomId`, `role`) and hang up on the other one, who has
   * nobody to talk to any more. If both slots are now empty the room is
   * destroyed. Reason is logged for telemetry. With `peer`, only when the seat
   * is still theirs: a host may have opened the room anew meanwhile.
   */
  leave(
    roomId: string,
    role: PeerRole,
    reason: 'disconnect' | 'replaced' | 'closed' = 'disconnect',
    peer?: SignallingPeer,
  ): void {
    const room = this.rooms.get(roomId)
    if (!room?.[role] || (peer && room[role] !== peer)) return
    room[role] = null
    room.lastActivity = this.now()
    this.log({ kind: 'left', roomId, role, reason })
    if (room.host === null && room.joiner === null) {
      this.rooms.delete(roomId)
      this.log({ kind: 'reaped', roomId, reason: 'empty' })
    } else if (!room.isOver) {
      room.isOver = true
      room[role === 'host' ? 'joiner' : 'host']?.close(OTHER_LEFT_CODE, 'other-left')
    }
  }

  /**
   * Forward `frame` from `(roomId, fromRole)` to the other role
   * in the same room. No-op when the other side is absent — the
   * relay is best-effort; the sender retries via its own
   * application-level logic if needed.
   *
   * `messageType` is the discriminator value extracted from the
   * frame for logging only; the relay does not parse the payload.
   */
  forward(roomId: string, fromRole: PeerRole, frame: string, messageType: string): void {
    const room = this.liveRoom(roomId)
    if (!room) return
    const toRole: PeerRole = fromRole === 'host' ? 'joiner' : 'host'
    const target = room[toRole]
    if (!target) return
    // Only count activity when a frame was actually relayed (both slots
    // occupied). Bumping unconditionally let a lone peer that keeps
    // sending (e.g. a host retrying SDP offers with no joiner) refresh
    // lastActivity forever, so a half-occupied room never hit the idle
    // sweep — defeating the documented reap.
    room.lastActivity = this.now()
    target.send(frame)
    this.log({ kind: 'message', roomId, from: fromRole, to: toRole, type: messageType })
  }

  /**
   * Reap rooms idle longer than `idleMs`. Intended to be invoked
   * by a periodic timer from the owning server.
   */
  sweep(): void {
    const threshold = this.now() - this.idleMs
    for (const [roomId, room] of this.rooms) {
      if (room.lastActivity > threshold) continue
      room.host?.close()
      room.joiner?.close()
      this.rooms.delete(roomId)
      this.log({ kind: 'reaped', roomId, reason: 'idle' })
    }
  }

  private liveRoom(roomId: string): Room | undefined {
    const room = this.rooms.get(roomId)
    return room?.isOver ? undefined : room
  }

  private createRoom(roomId: string): Room {
    const room: Room = { roomId, host: null, joiner: null, lastActivity: this.now(), isOver: false }
    this.rooms.set(roomId, room)
    return room
  }
}
