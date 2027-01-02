/** Pictures that show one after the other. */

import { describe, expect, it } from '@gjsify/unit'

import { inTurn } from './in-turn.ts'

export default async () => {
  await describe('pictures in turn', async () => {
    const both = [
      { name: 'one', ms: 200 },
      { name: 'two', ms: 100 },
    ]

    await it('come over and over again, each for its time', async () => {
      const seen = [0, 199, 200, 299, 300, 500].map((ms) => {
        const turn = inTurn(both, ms)
        return [turn?.now.name, turn?.untilNext]
      })
      expect(seen).toStrictEqual([
        ['one', 200],
        ['one', 1],
        ['two', 100],
        ['two', 1],
        ['one', 200],
        ['two', 100],
      ])
    })

    await it('have no next one where there is only one, and none where there is nothing', async () => {
      expect([inTurn([both[0]], 900)?.untilNext, inTurn([], 40)]).toStrictEqual([Number.POSITIVE_INFINITY, null])
    })

    await it('stay long enough for an eye, whatever a file says', async () => {
      const short = [0, 1].map((name) => ({ name, ms: 0 }))
      expect([39, 40].map((ms) => inTurn(short, ms)?.now.name)).toStrictEqual([0, 1])
    })
  })
}
