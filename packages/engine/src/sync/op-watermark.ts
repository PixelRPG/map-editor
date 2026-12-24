import { classifyOp } from './op-category.ts'

/**
 * Watermark the snapshot host stamps onto the {@link ProjectSnapshot}
 * so a joiner can skip the ops it held whose effects the snapshot already
 * contains.
 */
export interface SnapshotOpWatermark {
  /** The snapshot host's stable peer id — only its ops are covered. */
  peerId: string
  /**
   * The host's next COMMAND-op sequence number, read synchronously at
   * snapshot-capture start. Every command op from `peerId` with
   * `seq < nextSeq` was applied to the host's engine before the
   * capture read any state, so its effect is inside the snapshot.
   *
   * Scoped to the command category on purpose: the project-op counter
   * on the same channel is an independent sequence carrying the same
   * `peerId`, so a project op with a low `seq` would otherwise look
   * "already in the snapshot" and be dropped.
   */
  nextSeq: number
  /**
   * The same for the edits of the project record, which are counted on their
   * own. Absent from an older host: the joiner then applies all it held.
   */
  projectNextSeq?: number
}

/**
 * `true` when the op is covered by the watermark — i.e. it is a COMMAND
 * op carrying the watermark peer's id and a seq strictly below
 * `nextSeq`, meaning its effect is already part of the snapshot the
 * joiner loaded.
 *
 * The category is part of the key. `origin` (AI attribution) is
 * deliberately NOT: an op the assistant initiated still rides the
 * hosting peer's `(peerId, seq)` and must dedupe identically.
 */
export function isCoveredByWatermark(op: unknown, watermark: SnapshotOpWatermark): boolean {
  if (!op || typeof op !== 'object') return false
  // A project / session-protocol op shares the peerId but not the
  // sequence space the watermark counts, so it can never be covered.
  if (classifyOp(op) !== 'command') return false
  const candidate = op as { peerId?: unknown; seq?: unknown }
  return (
    candidate.peerId === watermark.peerId &&
    typeof candidate.seq === 'number' &&
    Number.isInteger(candidate.seq) &&
    candidate.seq < watermark.nextSeq
  )
}
