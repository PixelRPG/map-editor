import type { LineEvents } from './line-events.ts'
import type { PeerSessionEventMap, PeerSessionState } from './types.ts'

/** What a `DeviceLine` stands on: WebRTC between two apps (`PeerSession`), or one socket to a page that came from the app itself (`SocketSession`). */
export interface LineSession {
  readonly events: Pick<LineEvents<PeerSessionEventMap>, 'on'>
  /** What of the fast messages is still under way, in bytes or characters. */
  readonly fastBacklog: number
  /** Why it did not come about, or ended. */
  readonly failure: Error | null
  connect(): Promise<void>
  getState(): PeerSessionState
  isReconnecting(): boolean
  /** Arrives for sure and in order. */
  sendOp(op: unknown): void
  /** May be left out. */
  sendAwareness(data: unknown): void
  close(reason?: string): void
}
