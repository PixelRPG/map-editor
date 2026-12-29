import { Room } from './room.ts'
import type { PeerRole, SignallingPeer } from './types.ts'

/** How long a room is kept in which nothing happens. */
const DEFAULT_ROOM_IDLE_MS = 5 * 60 * 1000
/** Far more than play at once today, and a bound for the memory of the process. */
const DEFAULT_MAX_ROOMS = 1000

export interface RoomManagerOptions {
  /** How long a room is kept in which nothing happens. Default 5 minutes. */
  idleMs?: number
  /** Rooms at the same time. Default 1000. */
  maxRooms?: number
  /** Used by the periodic sweep — overridable for tests. */
  now?: () => number
  /** Diagnostics hook (defaults to no-op). */
  log?: (event: RoomEvent) => void
}

/** Why somebody gets no seat. */
export type Refusal = 'slot-taken' | 'no-room' | 'full' | 'too-many-rooms'

export type RoomEvent =
  | { kind: 'joined'; roomId: string; role: PeerRole }
  | { kind: 'left'; roomId: string; role: PeerRole }
  | { kind: 'message'; roomId: string; from: PeerRole; to: PeerRole; type: string }
  | { kind: 'rejected'; roomId: string; role: PeerRole; reason: Refusal }
  | { kind: 'reaped'; roomId: string }

/**
 * Which room is open under which code. Whoever has a seat holds the
 * {@link Room} itself, so somebody late to leave cannot touch the one that was
 * opened under the same code since.
 */
export class RoomManager {
  private readonly rooms = new Map<string, Room>()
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

  /** Open a room for a host. A code that is taken stays with who has it: they may be playing. */
  open(roomId: string, host: SignallingPeer): Room | Refusal {
    if (this.rooms.has(roomId)) return this.refuse(roomId, 'host', 'slot-taken')
    if (this.rooms.size >= this.maxRooms) return this.refuse(roomId, 'host', 'too-many-rooms')
    const room = new Room(roomId, host, { now: this.now, log: this.log })
    this.rooms.set(roomId, room)
    this.log({ kind: 'joined', roomId, role: 'host' })
    return room
  }

  /** The room a guest can take a seat in. */
  find(roomId: string): Room | Refusal {
    const room = this.rooms.get(roomId)
    if (!room) return this.refuse(roomId, 'joiner', 'no-room')
    if (room.isFull) return this.refuse(roomId, 'joiner', 'full')
    this.log({ kind: 'joined', roomId, role: 'joiner' })
    return room
  }

  /** Its host is gone. */
  end(room: Room): void {
    room.end()
    if (this.rooms.get(room.roomId) !== room) return
    this.rooms.delete(room.roomId)
    this.log({ kind: 'left', roomId: room.roomId, role: 'host' })
  }

  /** Clear away the rooms in which nothing happened for too long. */
  sweep(): void {
    for (const [roomId, room] of this.rooms) {
      if (!room.isIdleSince(this.now() - this.idleMs)) continue
      this.rooms.delete(roomId)
      room.clear()
      this.log({ kind: 'reaped', roomId })
    }
  }

  private refuse(roomId: string, role: PeerRole, reason: Refusal): Refusal {
    this.log({ kind: 'rejected', roomId, role, reason })
    return reason
  }
}
