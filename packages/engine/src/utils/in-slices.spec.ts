/** Work in slices: how long one is, and when the rest is dropped. */

import { describe, expect, it } from '@gjsify/unit'
import { atOnce, type Bits, inSlices, SLICE_MS } from './in-slices.ts'

/** Five bits of `ms` each, by a clock of its own. */
function work(ms: number) {
  const state = { now: 0, done: 0, turns: 0, isWanted: true }
  function* bits(): Bits<string> {
    for (let i = 0; i < 5; i++) {
      state.now += ms
      state.done++
      yield
    }
    return 'made'
  }
  const turns = {
    now: () => state.now,
    isWanted: () => state.isWanted,
    next: async () => void state.turns++,
  }
  return { state, bits, turns }
}

export default async () => {
  await describe('work in slices', async () => {
    await it('puts as many bits into one as there is time for', async () => {
      const [long, short] = [work(SLICE_MS), work(SLICE_MS / 2)]
      expect(await inSlices(long.bits(), long.turns)).toStrictEqual({ made: 'made' })
      expect(await inSlices(short.bits(), short.turns)).toStrictEqual({ made: 'made' })
      expect([long.state.turns, short.state.turns]).toStrictEqual([5, 2])
    })

    await it('leaves the rest when nobody wants it any more', async () => {
      const { state, bits, turns } = work(SLICE_MS)
      const next = async () => {
        if (++state.turns === 2) state.isWanted = false
      }
      expect(await inSlices(bits(), { ...turns, next })).toBe(null)
      expect(state.done).toBe(2)
    })

    await it('can be done at once', async () => {
      const { state, bits } = work(SLICE_MS)
      expect([atOnce(bits()), state.done, state.turns]).toStrictEqual(['made', 5, 0])
    })
  })
}
