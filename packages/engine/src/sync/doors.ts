import { connectRelay, openRelayRoom, type RelayAddress } from './relay-line.ts'
import type { TextWire } from './text-wire.ts'
import type { SignallingTransport } from './types.ts'

/** What leads to the other device: a way to find each other over, or a socket the whole line goes over. */
export type LineWay = SignallingTransport | TextWire

/** What a host hears of its door. */
export interface AtTheDoor {
  /** Somebody came, with a line of their own. `from`: the address of their device, where the door knows it. */
  onPeerConnected: (way: LineWay, from?: string) => void
  /** Whether somebody could come at all right now. */
  onReachable?: (reachable: boolean) => void
}

/** Opens the way in for those who know the room: at the relay, or at this device for those in the same network. */
export interface OpenDoor {
  (
    roomId: string,
    on: AtTheDoor,
  ): Promise<{
    /** Nobody new can come. Who is in keeps the line. */
    close(): void
    /** Nobody new is wanted for a while. Whoever knows the room still finds it; no list says that it is there. */
    rest?(isResting: boolean): void
  }>
  /** Who comes has a `TextWire`, so this device needs no WebRTC. */
  readonly isWholeLine?: true
}

/** The guest's way to that door. */
export interface DoorTo {
  (roomId: string): Promise<LineWay>
  /** It leads to a `TextWire`, so this device needs no WebRTC. */
  readonly isWholeLine?: true
}

export interface RelayWay extends Omit<RelayAddress, 'roomId'> {
  relayTimeoutMs?: number
}

export const doorAtRelay =
  ({ relayTimeoutMs, ...relay }: RelayWay): OpenDoor =>
  (roomId, on) =>
    openRelayRoom({ ...relay, ...on, roomId }, relayTimeoutMs)

export const doorToRelay =
  ({ relayTimeoutMs, ...relay }: RelayWay): DoorTo =>
  (roomId) =>
    connectRelay({ ...relay, roomId }, relayTimeoutMs)

/** Several ways in under one code. It is open when at least one of them is. */
export function anyDoor(...doors: readonly OpenDoor[]): OpenDoor {
  const door: OpenDoor = async (roomId, on) => {
    const all = await Promise.allSettled(doors.map((one) => one(roomId, on)))
    const open = all.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []))
    if (open.length === 0) throw all.find((one) => one.status === 'rejected')?.reason ?? new Error('no door')
    return {
      close() {
        for (const one of open) one.close()
      },
      rest(isResting) {
        for (const one of open) one.rest?.(isResting)
      },
    }
  }
  return doors.some(({ isWholeLine }) => isWholeLine) ? Object.assign(door, { isWholeLine: true as const }) : door
}
