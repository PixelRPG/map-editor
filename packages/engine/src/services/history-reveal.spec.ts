import { describe, expect, it } from '@gjsify/unit'

import { revealTarget } from './history-reveal.ts'

const grid = { pos: { x: 0, y: 0 }, tileWidth: 16, tileHeight: 16 }
const view = {
  pos: { x: 100, y: 100 },
  zoom: 1,
  resolution: { width: 200, height: 200 },
  inset: { top: 0, right: 0, bottom: 0, left: 0 },
}

export default async () => {
  await describe('revealTarget', async () => {
    await it('leaves the camera alone while a touched cell is in view', async () => {
      const cells = [
        { tileX: 2, tileY: 2 },
        { tileX: 90, tileY: 90 },
      ]
      expect(revealTarget(grid, cells, view)).toBeNull()
    })

    await it('pans to a touched cell when none is in view', async () => {
      expect(revealTarget(grid, [{ tileX: 40, tileY: 2 }], view)).toStrictEqual({ x: 648, y: 40 })
    })

    await it('counts a cell under the bottom sheet as out of view', async () => {
      const covered = { ...view, inset: { ...view.inset, bottom: 100 } }
      expect(revealTarget(grid, [{ tileX: 6, tileY: 10 }], covered)).toStrictEqual({ x: 104, y: 218 })
    })

    await it('has nowhere to go without cells', async () => {
      expect(revealTarget(grid, [], view)).toBeNull()
    })
  })
}
