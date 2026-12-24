import type { PeerRole } from '@pixelrpg/engine'

import type { CollabSession } from './collab-session.ts'

export type SessionState =
  | { kind: 'idle' }
  | { kind: 'browsing' }
  | { kind: 'hosting'; roomId: string; port: number }
  | { kind: 'connecting' }
  /**
   * Guest only: the host's game was copied to `sandboxProjectPath` and is being
   * opened. Edits that arrive meanwhile wait in `collab`.
   */
  | {
      kind: 'opening-copy'
      role: PeerRole
      roomId: string
      collab: CollabSession
      sandboxProjectPath: string
    }
  | { kind: 'connected'; role: PeerRole; roomId: string; collab: CollabSession }

/** The two arms that carry a live {@link CollabSession}. */
export type LiveSessionState = Extract<SessionState, { collab: CollabSession }>

/** A join would replace a session that is being established or running. A host's own room is closed first. */
const JOIN_BLOCKING: readonly SessionState['kind'][] = ['connecting', 'opening-copy', 'connected']

/** Hosting is refused while any session is live — one session per maker. */
const HOSTING_BLOCKING: readonly SessionState['kind'][] = ['connected', 'connecting', 'opening-copy', 'hosting']

export function blocksJoin(kind: SessionState['kind']): boolean {
  return JOIN_BLOCKING.includes(kind)
}

export function blocksHosting(kind: SessionState['kind']): boolean {
  return HOSTING_BLOCKING.includes(kind)
}

/** Whether the state carries a `collab` to close / compare against. */
export function hasLiveCollab(state: SessionState): state is LiveSessionState {
  return state.kind === 'connected' || state.kind === 'opening-copy'
}

/**
 * Where to land after a session ends or fails: back to `browsing` if
 * the welcome view was browsing when the session started, else `idle`.
 */
export function preSessionState(wasBrowsing: boolean): SessionState {
  return wasBrowsing ? { kind: 'browsing' } : { kind: 'idle' }
}
