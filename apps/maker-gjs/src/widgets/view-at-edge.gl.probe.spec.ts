/**
 * A house held still at the lower edge of the map, in the real window: the view
 * goes on under it for as long as the finger lies there. Needs GTK and a display
 * with GL. Speed, zones and every way to end it are in the specs of the engine.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
/** It opens a whole game, and GL is slow in software. */
const PATIENT = { timeout: 60_000 }
/** A tile in the zoom of the probe: the house goes by whole ones, the view by less. */
const TILE_PX = 32

export default async () => {
  await describe('a house held at the edge of the window', async () => {
    const probe = isGjs ? await import('./view-at-edge.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL: a house at the edge of the window')
      return
    }

    for (const size of [
      { width: 1000, height: 640 },
      { width: 360, height: 640 },
    ]) {
      await it(
        `is carried on by a finger that lies still, ${size.width} px wide, and one Undo brings it back`,
        async () => {
          const { went, offsets, after, doors } = await probe.holdAtTheLowerEdge(size)
          expect(went).toBeGreaterThan(200)
          const [taken, held] = offsets
          const besides = held.map((px, i) => Math.abs(px - taken[i]))
          // By less than half a tile, however long a picture takes to draw.
          expect(Math.max(...besides)).toBeLessThanOrEqual(TILE_PX / 2 + 1)
          expect(after[1]).toBe(after[0])
          const [before, put, undone] = doors
          // The way of the finger and that of the view.
          expect(put[1] - before[1]).toBeGreaterThan(200 / TILE_PX)
          expect(undone).toStrictEqual(before)
        },
        PATIENT,
      )
    }
  })
}
