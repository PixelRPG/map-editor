import { describe, expect, it } from '@gjsify/unit'

import type { DeviceLine } from './device-line.ts'
import { JoinError, type JoinProblem } from './join-error.ts'
import { comeBack, joinProblemIn, sayGoodbyeLate } from './way-back.ts'

/** A door that says one thing after the other, a second apart, and lets in after that. */
function door(...problems: JoinProblem[]) {
  const clock = { now: 0 }
  const seen = { tries: 0, goodbyes: 0 }
  const line = {
    leave: async () => {
      seen.goodbyes++
    },
  } as unknown as DeviceLine
  const join = async () => {
    seen.tries++
    clock.now += 1_000
    const problem = problems.shift()
    if (problem) throw new JoinError(problem)
    return line
  }
  return { clock, seen, line, join, way: { until: 10_000, now: () => clock.now, restMs: 1 } }
}

const problemOf = (tried: Promise<unknown>) => tried.then(() => null, joinProblemIn)

export default async () => {
  await describe('the way back to a place that waits', async () => {
    await it('is tried again as long as they may only be out of reach', async () => {
      const { join, way, line, seen } = door('no-answer', 'not-found', 'failed', 'no-relay')
      expect(await comeBack(join, way)).toBe(line)
      expect(seen.tries).toBe(5)
    })

    await it('ends with an answer', async () => {
      const { join, way, seen } = door('no-answer', 'too-late')
      expect(await problemOf(comeBack(join, way))).toBe('too-late')
      expect(seen.tries).toBe(2)
    })

    await it('is tried once when the time is over, and not again', async () => {
      const { clock, join, way, seen } = door('no-answer')
      clock.now = 20_000
      expect(await problemOf(comeBack(join, way))).toBe('no-answer')
      expect(seen.tries).toBe(1)
    })

    await it('is called off between two tries', async () => {
      const { join, way, seen } = door('no-answer')
      const callOff = new AbortController()
      const tried = problemOf(comeBack(join, { ...way, signal: callOff.signal, restMs: 20 }))
      await Promise.resolve()
      callOff.abort()
      expect(await tried).not.toBe(null)
      expect(seen.tries).toBe(1)
    })
  })

  await describe('a goodbye they could not hear', async () => {
    await it('is said when they are there again, and nobody hears of it when that never happens', async () => {
      const there = door('no-answer', 'no-answer')
      await sayGoodbyeLate(there.join, there.way)
      expect(there.seen).toStrictEqual({ tries: 3, goodbyes: 1 })
      const gone = door(...Array<JoinProblem>(20).fill('no-answer'))
      await sayGoodbyeLate(gone.join, gone.way)
      expect(gone.seen.goodbyes).toBe(0)
    })

    await it('is not said when the place is given up already', async () => {
      const { clock, join, way, seen } = door()
      clock.now = 10_000
      await sayGoodbyeLate(join, way)
      expect(seen.tries).toBe(0)
    })
  })
}
