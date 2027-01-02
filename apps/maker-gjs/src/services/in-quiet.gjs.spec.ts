import { describe, expect, it, on } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import { InQuiet } from './in-quiet.ts'

/** Says what it did, one thing in each bit. */
function counting(to: number) {
  const did: number[] = []
  function* bits(): Generator<void, string> {
    for (let i = 1; i <= to; i++) {
      did.push(i)
      if (i < to) yield
    }
    return 'made'
  }
  return { did, bits: bits() }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('work that is done while nothing else is to be done', async () => {
      await it('begins later, goes on in pieces and says when it is done', async () => {
        const { did, bits } = counting(3)
        const done: string[] = []
        new InQuiet(bits, (made) => done.push(made), 0)
        expect(did).toStrictEqual([])
        await until(() => done.length > 0)
        expect([did, done]).toStrictEqual([[1, 2, 3], ['made']])
      })

      await it('is there at once for whoever asks, done once, and tells nobody who waits', async () => {
        const { did, bits } = counting(3)
        const done: string[] = []
        const work = new InQuiet(bits, (made) => done.push(made), 0)
        expect([work.tryNow(), did]).toStrictEqual([null, [1]])
        expect([work.get(), work.get(), work.tryNow()?.made, did]).toStrictEqual(['made', 'made', 'made', [1, 2, 3]])
        // Made later than that one, so its turn would have been before.
        let isLater = false
        new InQuiet(counting(1).bits, () => {
          isLater = true
        })
        await until(() => isLater)
        expect(done).toStrictEqual([])
      })

      await it('is left lying once nobody waits for it', async () => {
        const { did, bits } = counting(3)
        const work = new InQuiet(bits, undefined, 0)
        work.tryNow()
        work.stop()
        let isLater = false
        new InQuiet(
          counting(5).bits,
          () => {
            isLater = true
          },
          0,
        )
        await until(() => isLater)
        expect(did).toStrictEqual([1])
      })
    })
  })
}
