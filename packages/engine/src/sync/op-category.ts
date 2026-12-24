/**
 * The CATEGORY half of an op's identity on the reliable channel.
 *
 * Three unrelated message families share one ordered-reliable data
 * channel: scene `Command` ops, `__project/*` project ops, and
 * `__session/*` protocol frames. Each family is sequenced by its own
 * counter — `SessionController`'s command counter and `CollabSession`'s
 * project-op counter both start at 0 — and every one of them stamps the
 * SAME `peerId`. So `(peerId, seq)` is NOT unique on that channel:
 * `{peer: 'host', seq: 3}` names one command op AND one project op.
 *
 * Anything that dedupes or watermarks on `(peerId, seq)` therefore has
 * to carry the category too, or it will confuse a project op for a
 * command op. It works solo and desyncs a joiner.
 *
 * The category is derived from `kind`, which every family already
 * prefixes distinctly, so no wire-format change is needed: the
 * discriminator was always on the envelope, it just was not consulted.
 */

import { isProjectOp } from './project-operations.ts'
import { isSessionProtocolOp } from './session-protocol.ts'

/** Which message family an op on the reliable channel belongs to. */
export type OpCategory = 'command' | 'project' | 'session-protocol'

/**
 * Classify a raw inbound/outbound op. Anything that is not prefixed as
 * a project op or a session-protocol frame is a scene `Command` op —
 * including malformed values, which the command path rejects on its own
 * terms.
 */
export function classifyOp(op: unknown): OpCategory {
  if (isSessionProtocolOp(op)) return 'session-protocol'
  if (isProjectOp(op)) return 'project'
  return 'command'
}
