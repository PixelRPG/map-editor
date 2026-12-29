import {
  LINE_BUSY_CODE,
  NO_ROOM_CODE,
  OTHER_LEFT_CODE,
  type HostWord,
  RELAY_SEATS,
  type RelayWord,
} from '@pixelrpg/engine/relay'
import { isRelayed } from './request-routing.ts'
import type { RoomEvent } from './room-manager.ts'
import type { SignallingPeer } from './types.ts'

/** What a guest may hear from the host when it is hung up on; anything else is "the other one left". */
const HOST_CODES = [LINE_BUSY_CODE, NO_ROOM_CODE]

export interface RoomSurroundings {
  now: () => number
  log: (event: RoomEvent) => void
}

/**
 * One host and its guests, from the host's coming until it goes. Guests never
 * hear of each other: each talks to the host and to nobody else.
 */
export class Room {
  private readonly guests = new Map<number, SignallingPeer>()
  private lastGuest = 0
  private lastActivity: number

  constructor(
    readonly roomId: string,
    private readonly host: SignallingPeer,
    private readonly around: RoomSurroundings,
  ) {
    this.lastActivity = around.now()
  }

  get isFull(): boolean {
    return this.guests.size >= RELAY_SEATS
  }

  /** Without a word since then. A host alone says nothing that counts, or a forgotten one would stay for ever. */
  isIdleSince(time: number): boolean {
    return this.lastActivity <= time
  }

  /** Take a seat. The number is for this guest alone and never given again in this room. */
  enter(peer: SignallingPeer): number {
    const guest = ++this.lastGuest
    this.guests.set(guest, peer)
    this.lastActivity = this.around.now()
    this.tellHost({ guest, event: 'came' })
    return guest
  }

  /** Pass a message of a guest on to the host. */
  fromGuest(guest: number, message: { type: string }): void {
    if (!this.guests.has(guest)) return
    this.lastActivity = this.around.now()
    this.tellHost({ guest, message })
    this.around.log({ kind: 'message', roomId: this.roomId, from: 'joiner', to: 'host', type: message.type })
  }

  /** Do what the host says. Answers whether that was anything it may say. */
  fromHost(word: HostWord): boolean {
    if ('type' in word) {
      if (this.guests.size > 0) this.lastActivity = this.around.now()
      return true
    }
    const peer = this.guests.get(word.guest)
    if ('close' in word) {
      this.guests.delete(word.guest)
      peer?.close(HOST_CODES.includes(word.close) ? word.close : OTHER_LEFT_CODE, 'closed-by-host')
      return true
    }
    const { type } = word.message as { type?: unknown }
    if (typeof type !== 'string' || !isRelayed(type)) return false
    if (!peer) return true
    this.lastActivity = this.around.now()
    peer.send(JSON.stringify(word.message))
    this.around.log({ kind: 'message', roomId: this.roomId, from: 'host', to: 'joiner', type })
    return true
  }

  guestLeft(guest: number): void {
    if (this.guests.delete(guest)) this.tellHost({ guest, event: 'gone' })
    this.around.log({ kind: 'left', roomId: this.roomId, role: 'joiner' })
  }

  /** The host is gone: nobody has anybody to talk to. */
  end(): void {
    this.hangUp(OTHER_LEFT_CODE, 'other-left')
  }

  /** Nothing happened for too long. */
  clear(): void {
    this.hangUp()
    this.host.close()
  }

  private hangUp(code?: number, reason?: string): void {
    for (const peer of this.guests.values()) peer.close(code, reason)
    this.guests.clear()
  }

  private tellHost(word: RelayWord): void {
    this.host.send(JSON.stringify(word))
  }
}
