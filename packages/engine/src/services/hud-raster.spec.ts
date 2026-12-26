import { describe, expect, it } from '@gjsify/unit'
import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { context2d } from './canvas-2d.ts'
import { type HudPicture, rasterHudSlot } from './hud-raster.ts'
import { paintBaseSkin } from './skin-picture.ts'
import { BUILT_IN_SKIN_IDS, resolveUiSkin } from './ui-skin.ts'

const HEARTS: HudSlotSpec = { id: 'hearts', kind: 'pips', icon: 'heart', anchor: 'top-left', order: 0 }

/** How bright, 0 to 255, what is drawn is on its way in from each side in the middle rows: the first two pixels. */
function edges({ canvas }: HudPicture, k: number): { first: number; second: number }[] {
  const { width, height } = canvas
  const { data } = (context2d(canvas) as CanvasRenderingContext2D).getImageData(0, 0, width, height)
  const at = (x: number, y: number) => {
    const i = (Math.floor((y + 0.5) * k) * width + Math.floor((x + 0.5) * k)) * 4
    return data[i + 3] === 0 ? null : (data[i] + data[i + 1] + data[i + 2]) / 3
  }
  return [5, 6, 7].flatMap((y) =>
    [
      [0, 1],
      [width / k - 1, -1],
    ].map(([from, step]) => {
      let x = from
      while (at(x, y) === null) x += step
      return { first: at(x, y) as number, second: at(x + step, y) as number }
    }),
  )
}

export default async () => {
  const drawn = typeof document !== 'undefined' ? it : it.skip

  await describe('the hearts of the hero', async () => {
    await drawn('have a light line around their dark one, in every skin and at every scale', async () => {
      for (const base of BUILT_IN_SKIN_IDS) {
        const skin = resolveUiSkin({ base })
        for (const k of [1, 3]) {
          const picture = rasterHudSlot({ skin, picture: paintBaseSkin(skin) }, HEARTS, { filled: 1, total: 3 }, k, 200)
          expect(picture !== null).toBe(true)
          const seen = edges(picture as HudPicture, k)
          expect([base, k, seen.every(({ first, second }) => first > 200 && second < 60)]).toStrictEqual([
            base,
            k,
            true,
          ])
        }
      }
    })
  })
}
