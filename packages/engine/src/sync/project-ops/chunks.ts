/** A payload too long for one op, cut into ops and put together again. */

import {
  buildChunkEnvelopes,
  CHUNK_SIZE_BYTES,
  type ChunkEnvelope,
  ChunkReassembler as SharedChunkReassembler,
} from '../chunking.ts'

/**
 * Per-chunk payload budget for a sprite-set transfer (chars of the
 * JSON-serialised {@link SpriteSetAddPayload}). 16 KiB matches the
 * snapshot-chunk size in `session-protocol.ts` — well under the WebRTC
 * SCTP `max-message-size` ceiling (RFC 8841 default 64 KiB), above
 * which `webrtcbin` silently drops the send.
 */
export const SPRITESET_CHUNK_SIZE = CHUNK_SIZE_BYTES

/** The shared body of every chunked project-op (add + update). */
export type ChunkBody = ChunkEnvelope

/**
 * Slice a JSON string into ordered {@link ChunkBody} envelopes tagged
 * with `kind` (without the per-op `peerId`/`seq`, which the transport
 * stamps). Always emits at least one chunk so an empty/tiny payload
 * still round-trips. `transferId` groups the chunks for reassembly.
 */
export function buildChunks<K extends string>(
  kind: K,
  transferId: string,
  json: string,
): Array<{ kind: K; payload: ChunkBody }> {
  return buildChunkEnvelopes(transferId, json, SPRITESET_CHUNK_SIZE).map((payload) => ({ kind, payload }))
}

/**
 * Accumulates chunk ops by `transferId` until a transfer is complete,
 * then returns the parsed payload of type `T`. Thin adapter over the
 * shared validated {@link SharedChunkReassembler} (`chunking.ts`):
 * protocol violations (malformed envelope, mid-stream `totalChunks`
 * change, parse failure) are logged via `console.warn` and the
 * transfer is dropped — project-ops are best-effort upserts, so
 * "warn + wait for the next full re-send" beats failing the session.
 */
export class OpChunkReassembler<T> {
  private readonly inner = new SharedChunkReassembler<T>()

  /** Feed one chunk; returns the payload once the last chunk arrives, else null. */
  accept(op: { payload: ChunkBody }): T | null {
    const result = this.inner.accept(op.payload)
    if (result.status === 'done') return result.payload
    if (result.status === 'error') {
      console.warn(`[project-operations] dropped chunked transfer: ${result.reason}`)
    }
    return null
  }

  /** Drop any partially-received transfers (e.g. on session close). */
  clear(): void {
    this.inner.clear()
  }
}
