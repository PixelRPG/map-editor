/**
 * Session-protocol message kinds — messages that travel on the
 * reliable op channel but are NOT commands (no engine state
 * mutation). The `__session/` prefix is the discriminator the
 * SessionController uses to filter them out before dispatching
 * to the command registry.
 *
 * Keeping these on the existing op channel (instead of a third
 * data channel) is the simple-wins-over-pure approach: there's
 * little protocol traffic at peak, the messages need reliable
 * + ordered delivery anyway (same as commands), and adding a
 * channel costs SDP/ICE/wire/code surface.
 *
 * Naming convention:
 *   - `__session/snapshot-request` — joiner asks host for its
 *     current project state. Payload: `{ roomId }` for tagging.
 *   - `__session/snapshot-response` — host's reply. Payload:
 *     `{ snapshot: ProjectSnapshot }` (the wire-serialised form).
 *
 * The `__` prefix matches the existing internal-prefix idiom in
 * the codebase (`__GJSIFY_DEBUG_*` etc.). Future session-control
 * kinds (e.g. `__session/leave-broadcast`, `__session/role-
 * migrate`) share the same prefix.
 */

import type { MapCopy } from './map-copy.ts'
import type { ProjectSnapshot } from './project-snapshot.ts'

export const SESSION_PROTOCOL_PREFIX = '__session/'
export const SNAPSHOT_REQUEST_KIND = '__session/snapshot-request'
export const SNAPSHOT_RESPONSE_KIND = '__session/snapshot-response'
/**
 * Snapshot-payload chunking kind — see {@link SnapshotChunkOp}.
 * Hosts MAY split the JSON-serialised snapshot into a sequence of
 * these chunks instead of a single `SNAPSHOT_RESPONSE_KIND` op.
 * Joiners that received a `__session/snapshot-request` op MUST
 * accumulate every `SNAPSHOT_CHUNK_KIND` op until `totalChunks`
 * have arrived, then parse the concatenated JSON. Required when
 * the serialised snapshot exceeds the WebRTC SCTP `max-message-
 * size` (RFC 8841 default: 64 KiB) — single `send_message` calls
 * above that limit are silently dropped by GStreamer webrtcbin
 * (the underlying SCTP impl), as discovered in the 2026-06-01
 * pixel-rpg/map-editor hand-test (a 1.27 MB snapshot response
 * never reached the joiner).
 */
export const SNAPSHOT_CHUNK_KIND = '__session/snapshot-chunk'

/** Joiner → host: "send me your current project state". */
export interface SnapshotRequestOp {
  kind: typeof SNAPSHOT_REQUEST_KIND
  /** `version` and `keepsWork` as in `ProjectSnapshot`, about the guest's app. No version: one before 14. */
  payload: { roomId: string; version?: number; keepsWork?: true }
  peerId: string
  /** Per-peer monotonic sequence. Same shape as a normal Operation. */
  seq: number
}

/** Host → joiner: project state for the requesting room, or only its version, for an app with another one. */
export interface SnapshotResponseOp {
  kind: typeof SNAPSHOT_RESPONSE_KIND
  payload: { snapshot: ProjectSnapshot | Pick<ProjectSnapshot, 'version'> }
  peerId: string
  seq: number
}

/**
 * Host → joiner: one chunk of a JSON-serialised snapshot payload.
 *
 * The host sends `totalChunks` of these in order (chunk indices
 * 0..totalChunks-1). The receiver accumulates `data` substrings
 * indexed by `chunkIndex` and parses the concatenated string as a
 * {@link ProjectSnapshot} once all chunks have arrived.
 *
 * Why JSON-string chunking rather than base64 / binary fragments:
 * the op channel is text-only (we already `JSON.stringify` the
 * envelope), so substring-of-JSON keeps the wire shape uniform
 * with the rest of the op protocol. Reassembly is a plain
 * `chunks.join('')` followed by `JSON.parse`. The chunk size
 * upstream is conservative (16 KiB per chunk) so the envelope
 * stays well under the SCTP `max-message-size` ceiling for
 * default WebRTC peers.
 *
 * Order: the reliable+ordered data channel guarantees in-order
 * delivery, so the receiver can append chunks as they arrive
 * without an explicit reorder pass — though we still index by
 * `chunkIndex` defensively so a future migration to unordered
 * delivery (or a re-sent chunk after a retransmit) is safe.
 */
export interface SnapshotChunkOp {
  kind: typeof SNAPSHOT_CHUNK_KIND
  payload: {
    chunkIndex: number
    totalChunks: number
    data: string
  }
  peerId: string
  seq: number
}

/**
 * "I am done sharing with you." Sent on the op channel rather than as the
 * signalling `bye`, so it arrives after everything that was sent before it.
 */
export const SESSION_END_KIND = '__session/end'

export interface SessionEndOp {
  kind: typeof SESSION_END_KIND
  payload: Record<string, never>
  peerId: string
  seq: number
}

/** Host → guest, once a map has been quiet for a moment: "is yours the same?" */
export const MAP_CHECK_KIND = '__session/map-check'

export interface MapCheckOp {
  kind: typeof MAP_CHECK_KIND
  payload: {
    mapId: string
    /** `mapDigest` of the host's map. */
    digest: string
    /** The host's next command seq: the guest must have applied everything below it. */
    nextSeq: number
    /** How many ops of the guest are in the host's map; see `Operation.seen`. */
    seen: number
  }
  peerId: string
  seq: number
}

/**
 * Host → guest, as {@link MAP_CHECK_KIND}, about the project record
 * (`projectDigest`). The numbers count project edits. An older guest passes it over.
 */
export const PROJECT_CHECK_KIND = '__session/project-check'

export interface ProjectCheckOp {
  kind: typeof PROJECT_CHECK_KIND
  /**
   * `wholes`: so many whole maps, sheets and pictures, and removals of them, came
   * from this guest and are here. No edit counts them. An older host does not say it.
   */
  payload: Omit<MapCheckOp['payload'], 'mapId'> & { wholes?: number }
  peerId: string
  seq: number
}

/** Guest → host: the answer when it is not. Silence means it is. */
export const MAP_DIFFERS_KIND = '__session/map-differs'

export interface MapDiffersOp {
  kind: typeof MAP_DIFFERS_KIND
  payload: { mapId: string }
  peerId: string
  seq: number
}

/** Guest → host: "mine is another one, send me yours." Only to a host that says it mends (`ProjectSnapshot.mends`). */
export const MAP_WANTED_KIND = '__session/map-wanted'

export interface MapWantedOp {
  kind: typeof MAP_WANTED_KIND
  payload: { mapId: string }
  peerId: string
  seq: number
}

/**
 * Host → guest: the answer. It holds every edit the host sent before it and
 * none it sends after it. The channel keeps the order, so the guest needs no
 * number to know which are in it.
 */
export const MAP_COPY_KIND = '__session/map-copy'

export interface MapCopyOp {
  kind: typeof MAP_COPY_KIND
  /** `copy` is `null` when there is no such map any more. `seen`: as in {@link MapCheckOp}. */
  payload: { mapId: string; copy: MapCopy | null; seen: number }
  peerId: string
  seq: number
}

export type SessionProtocolOp =
  | SnapshotRequestOp
  | SnapshotResponseOp
  | SnapshotChunkOp
  | SessionEndOp
  | MapCheckOp
  | ProjectCheckOp
  | MapDiffersOp
  | MapWantedOp
  | MapCopyOp

/**
 * Discriminator: is this raw op a session-protocol message that
 * the SessionController should route AROUND the command registry?
 * Other op kinds (`tile.paint`, `placement.add`, etc.) return
 * false and proceed through the normal command path.
 */
export function isSessionProtocolOp(rawOp: unknown): rawOp is SessionProtocolOp {
  if (!rawOp || typeof rawOp !== 'object') return false
  const k = (rawOp as { kind?: unknown }).kind
  return typeof k === 'string' && k.startsWith(SESSION_PROTOCOL_PREFIX)
}

/**
 * Build a snapshot-request envelope. Helper instead of literal
 * object so the type discriminator stays exact + the kind string
 * is single-source-of-truth.
 */
/** `version`: ours, `PROJECT_SNAPSHOT_VERSION`. Given and not imported, or the page of a browser would load the whole format with it. */
export function createSnapshotRequestOp(args: {
  peerId: string
  seq: number
  roomId: string
  version: number
}): SnapshotRequestOp {
  return {
    kind: SNAPSHOT_REQUEST_KIND,
    payload: { roomId: args.roomId, version: args.version, keepsWork: true },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build a snapshot-response envelope wrapping a captured ProjectSnapshot. */
export function createSnapshotResponseOp(args: {
  peerId: string
  seq: number
  snapshot: SnapshotResponseOp['payload']['snapshot']
}): SnapshotResponseOp {
  return {
    kind: SNAPSHOT_RESPONSE_KIND,
    payload: { snapshot: args.snapshot },
    peerId: args.peerId,
    seq: args.seq,
  }
}

/** Build one chunk op carrying a slice of the JSON-serialised snapshot. */
export function createSnapshotChunkOp(args: {
  peerId: string
  seq: number
  chunkIndex: number
  totalChunks: number
  data: string
}): SnapshotChunkOp {
  return {
    kind: SNAPSHOT_CHUNK_KIND,
    payload: {
      chunkIndex: args.chunkIndex,
      totalChunks: args.totalChunks,
      data: args.data,
    },
    peerId: args.peerId,
    seq: args.seq,
  }
}
