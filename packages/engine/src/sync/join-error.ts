import { LINE_BUSY_CODE, NO_ROOM_CODE, OTHER_LEFT_CODE, TOO_MANY_TRIES_CODE } from './close-codes.ts'
import { OtherKindError, SignallingClosedError, TOO_SLOW } from './types.ts'

/**
 * Why a join did not work, as far as a person can do something about it:
 *
 * - `not-found`: there is no such room
 * - `full`: nobody more fits in
 * - `busy`: we are in a session ourselves
 * - `turned-away`: the person there said No
 * - `not-answered`: the person there was asked and said nothing
 * - `too-late`: the seat we want back is not kept any more
 * - `is-building`: the person there works on the game between two runs, and only those who were in stay
 * - `other-kind`: they play and we build, or the other way round
 * - `other-version`: the two apps do not speak the same
 * - `unsupported`: this device cannot open a line to another one: a browser without WebRTC, or GStreamer lacks a part
 * - `too-many-tries`: the relay hears no more of us for a minute
 * - `no-relay`: the relay cannot be reached, so nobody knows
 * - `no-answer`: the room is there, but no line to its host came about
 * - `failed`: anything else
 */
export type JoinProblem =
  | 'not-found'
  | 'full'
  | 'busy'
  | 'turned-away'
  | 'not-answered'
  | 'too-late'
  | 'is-building'
  | 'other-kind'
  | 'other-version'
  | 'unsupported'
  | 'too-many-tries'
  | 'no-relay'
  | 'no-answer'
  | 'failed'

/** The technical reason is in `cause`, for the log and never for the screen. */
export class JoinError extends Error {
  constructor(
    public readonly problem: JoinProblem,
    cause?: unknown,
    /** What the person there is called, where they said it. */
    public readonly by: string | null = null,
  ) {
    super(`could not join: ${problem}`, { cause })
    this.name = 'JoinError'
  }
}

const PROBLEM_OF_CODE = new Map<number, JoinProblem>([
  [LINE_BUSY_CODE, 'full'],
  [NO_ROOM_CODE, 'not-found'],
  [OTHER_LEFT_CODE, 'no-answer'],
  [TOO_MANY_TRIES_CODE, 'too-many-tries'],
])

/** What went wrong on a line that did reach the host, or at least the relay. */
export function joinProblemOf(failure: Error | null): JoinProblem {
  if (failure instanceof OtherKindError) return 'other-kind'
  if (failure instanceof SignallingClosedError) return PROBLEM_OF_CODE.get(failure.code) ?? 'failed'
  return 'failed'
}

/** How a line came to its end: they said so, it broke, or they did not keep up and were let go. */
export type EndedBy = 'peer' | 'lost' | 'slow'

/** That, from the reason in the `closed` event of a `PeerSession`. */
export function endedByOf(reason: string): EndedBy {
  // The signalling line can bring the goodbye when the other one broke first.
  if (reason === 'ended') return 'peer'
  return reason === TOO_SLOW ? 'slow' : 'lost'
}
