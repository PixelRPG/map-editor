import { type DoorTo, JoinError, type JoinProblem, type joinDevice } from '@pixelrpg/engine'

/** Between two tries to get back in. */
export const REST_MS = 1_000

/** They may only be out of reach for a moment, or somewhere else. Whatever else is said is an answer. */
const PASSES: ReadonlySet<string> = new Set(['not-found', 'no-relay', 'no-answer', 'failed'] satisfies JoinProblem[])

export const mayPass = (problem: string): boolean => PASSES.has(problem)

export const problemOf = (error: unknown): JoinProblem => (error instanceof JoinError ? error.problem : 'failed')

export interface LateGoodbye {
  readonly code: string
  /** What our place is kept for. */
  readonly ticket: string
  /** So long it is kept. */
  readonly until: number
  readonly door: () => DoorTo
}

/**
 * Say goodbye to somebody who is out of reach, as soon as they are there again:
 * until then they wait for us, with our things in a bag nobody can open.
 */
export async function sayGoodbyeLate(
  { code, ticket, until, door }: LateGoodbye,
  join: typeof joinDevice,
  now: () => number,
): Promise<void> {
  while (now() < until) {
    try {
      const line = await join(code, { session: 'play', iceServers: [], door: door(), ticket, onlyBack: true })
      return await line.leave()
    } catch (error) {
      if (!mayPass(problemOf(error))) return
    }
    await new Promise((resolve) => setTimeout(resolve, REST_MS))
  }
}
