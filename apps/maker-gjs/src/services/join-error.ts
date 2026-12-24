import { LINE_BUSY_CODE, SignallingClosedError } from '@pixelrpg/engine'

/**
 * Why a join did not work, as far as a person can do something about it:
 * nobody answers there, somebody else is in already, we are in a session
 * ourselves, or anything else.
 */
export type JoinProblem = 'not-found' | 'full' | 'busy' | 'failed'

/** The technical reason is in `cause`, for the log and never for the screen. */
export class JoinError extends Error {
  constructor(
    public readonly problem: JoinProblem,
    cause?: unknown,
  ) {
    super(`could not join: ${problem}`, { cause })
    this.name = 'JoinError'
  }
}

/** What went wrong on a line that did reach the host. */
export function joinProblemOf(failure: Error | null): JoinProblem {
  return failure instanceof SignallingClosedError && failure.code === LINE_BUSY_CODE ? 'full' : 'failed'
}
