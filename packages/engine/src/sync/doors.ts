import { connectRelay, openRelayRoom, type RelayAddress } from './relay-line.ts'
import type { SignallingTransport } from './types.ts'

/** What a host hears of its door. */
export interface AtTheDoor {
  /** Somebody came, with a line of their own. `from`: the address of their device, where the door knows it. */
  onPeerConnected: (transport: SignallingTransport, from?: string) => void
  /** Whether somebody could come at all right now. */
  onReachable?: (reachable: boolean) => void
}

/** Opens the way in for those who know the room: at the relay, or at this device for those in the same network. */
export type OpenDoor = (
  roomId: string,
  on: AtTheDoor,
) => Promise<{
  /** Nobody new can come. Who is in keeps the line. */
  close(): void
}>

/** The guest's way to that door. */
export type DoorTo = (roomId: string) => Promise<SignallingTransport>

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
