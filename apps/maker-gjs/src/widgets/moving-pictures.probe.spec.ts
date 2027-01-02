/** What moves in the Library and the palette of the real app. Needs GTK and a display, so it skips (counted as ignored) without them. */

import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** The sign in the garden, which stands still, and is the picture of two things. */
const SIGN = 188
/** A piece of the pond. */
const WATER = 60
/** Steps that are pictures of the sheet. */
const DRAWN = { frames: [SIGN, SIGN + 1].map((spriteId) => ({ spriteId, duration: 300 })) }

export default async () => {
  await describe('pictures that move in the app', async () => {
    const probe = isGjs ? await import('./moving-pictures.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: a movement that is chosen is seen in the Library and the palette')
      return
    }

    await it('are seen where the game lists them, and a movement that is chosen at once', async () => {
      const app = await probe.openMoving('garden', 'garden')
      const has = () => [WATER, SIGN].map((id) => app.onSheet().includes(id))
      /** What moves before, with the movement and after it was taken back. */
      const seen = async <R>(read: () => R, isThere: () => boolean) => {
        const before = read()
        app.choose('garden', [SIGN], { way: 'sways' })
        await until(isThere)
        const during = read()
        app.choose('garden', [SIGN], undefined)
        await until(() => !isThere())
        return [before, during, read()]
      }
      const sheet = [
        [true, false],
        [true, true],
        [true, false],
      ]
      try {
        await app.library('graphics')
        expect(await seen(has, () => has()[1])).toStrictEqual(sheet)
        await app.palette('tiles')
        expect(await seen(has, () => has()[1])).toStrictEqual(sheet)
        for (const things of [() => app.library('things'), () => app.palette('things')]) {
          await things()
          const still = app.pictures()
          expect(await seen(app.pictures, () => app.pictures() > still)).toStrictEqual([still, still + 2, still])
        }
        await app.palette('tiles')
        app.choose('garden', [SIGN], DRAWN)
        await app.paintRed()
        // All red there is nothing left that could flow, so a picture that moves by steps of its own says it.
        await until(() => String(app.firstPixel(SIGN)) === String(probe.RED))
        expect(app.firstPixel(SIGN)).toStrictEqual(probe.RED)
      } finally {
        app.close()
      }
    })
  })
}
