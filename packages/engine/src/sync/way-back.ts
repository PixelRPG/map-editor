import type { DeviceLine } from './device-line.ts'
import { JoinError, type JoinProblem } from './join-error.ts'

/** Between two tries to get back in. */
const REST_MS = 1_000

/** They may only be out of reach for a moment, or somewhere else. Whatever else is said is an answer. */
const PASSES: ReadonlySet<string> = new Set(['not-found', 'no-relay', 'no-answer', 'failed'] satisfies JoinProblem[])

export const mayPass = (problem: string): boolean => PASSES.has(problem)

export const joinProblemIn = (error: unknown): JoinProblem => (error instanceof JoinError ? error.problem : 'failed')

export interface WayBack {
  /** So long the others wait, by the clock on the wall. */
  readonly until: number
  readonly now: () => number
  /** Calls it off after the try that is on. */
  readonly signal?: AbortSignal
  readonly restMs?: number
}

/**
 * Try to get in once, and then again and again as long as the others may only
 * be out of reach. Rejects with what the last try said.
 */
export async function comeBack(
  join: () => Promise<DeviceLine>,
  { until, now, signal, restMs = REST_MS }: WayBack,
): Promise<DeviceLine> {
  for (;;) {
    try {
      return await join()
    } catch (error) {
      if (signal?.aborted || !mayPass(joinProblemIn(error)) || now() + restMs >= until) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, restMs))
    if (signal?.aborted) throw new JoinError('failed')
  }
}

/**
 * Say goodbye to somebody who is out of reach, as soon as they are there again:
 * until then they wait for us, with our things in a bag nobody can open.
 * `join` comes in with our ticket or not at all.
 */
export async function sayGoodbyeLate(join: () => Promise<DeviceLine>, way: WayBack): Promise<void> {
  if (way.now() >= way.until) return
  // Whoever cannot be told gives the place up by themselves.
  const line = await comeBack(join, way).catch(() => null)
  await line?.leave()
}
