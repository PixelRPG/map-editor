/**
 * From World into a map and back in the real window: what one looks at stays in
 * its place. Needs GTK and a display with GL.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('from World into a map and back', async () => {
    const probe = isGjs ? await import('./map-keeps-its-place.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: from World into a map and back')
      return
    }
    const views = [
      ['desk', { width: 1280, height: 800 }, 3],
      ['phone', { width: 360, height: 640 }, 3],
    ] as const
    for (const [name, size, zoom] of views) {
      await it(
        `keeps the place in the window both ways (${name})`,
        async () => {
          const { world, map, back, chosen } = await probe.thereAndBack(size, zoom)
          const far = [...map, ...back].map((place) => {
            const { x, y } = place ?? { x: Number.NaN, y: Number.NaN }
            return [x - world.x, y - world.y]
          })
          const isNear = ([x = 0, y = 0]: number[], to: number) => Math.abs(x - to) <= 1 && Math.abs(y) <= 1
          expect(far.map((by, turn) => isNear(by, turn === 3 ? -40 : 0) || by)).toStrictEqual([true, true, true, true])
          expect(chosen).toBe('garden')
        },
        PATIENT,
      )
    }
  })
}
