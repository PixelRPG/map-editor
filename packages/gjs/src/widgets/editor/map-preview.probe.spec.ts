/** What a map preview draws, read back from the texture. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('map preview', async () => {
    const probe = isGjs ? await import('./map-preview.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: draws the tiles of a map')
      return
    }

    await it('draws each tile from its own place in the sheet, and nothing for one outside it', async () => {
      expect(probe.drawnTiles([4, 0, 5, 4, 9])).toStrictEqual([
        [50, 255],
        [10, 255],
        [60, 255],
        [50, 255],
        [0, 0],
      ])
    })

    await it('has no line between two tiles, also where a tile is no whole number of pixels', async () => {
      // 12.8 px a tile; 11.4 px with a height of 262.4; less than a pixel.
      expect([
        probe.pixelsWithHoles(40, 30, 16),
        probe.pixelsWithHoles(45, 23, 16),
        probe.pixelsWithHoles(600, 5, 16),
      ]).toStrictEqual([0, 0, 0])
    })

    await it('hands over single tiles, not the whole sheet for each', async () => {
      // Without a graphics card the whole sheet is read back per tile: seconds for a large map.
      expect(probe.drawnFrom([4, 0, 4])).toStrictEqual([2, 2, 2])
    })

    await it('draws a large map in pieces, and it looks as if drawn at once', async () => {
      expect(probe.drawnInPieces()).toStrictEqual({ pieces: 19, different: 0 })
    })

    await it('lets go of each picture it draws over, and of nothing it shows', async () => {
      // The garbage collector would do it at any time, and the map of an engine built just then stayed blank.
      expect(probe.letGo()).toStrictEqual([true, true, true, false])
    })

    await it('keeps no picture on the graphics card', async () => {
      expect(probe.keptOffTheCard()).toStrictEqual({ isCopy: true, isSame: true, isGone: true })
    })

    await it('shows no picture of a map that was edited while it was drawn', async () => {
      const [old, fresh] = probe.editedWhileDrawn()
      expect(old).toBe(null)
      expect(fresh).toStrictEqual([40, 8])
    })

    await it('reads a game once while its files stay as they are', async () => {
      expect(await probe.readsForThree('../../games/blank-starter/game-project.json')).toBe(1)
    })

    await it('reads it no more after the app was started anew', async () => {
      expect(await probe.readsForThree('../../games/zelda-like/game-project.json', true)).toBe(1)
    })

    await it('shows the title picture of a game that has one, also from the disk, and else a map', async () => {
      const title = [1920, 1080, true]
      expect(await probe.standsFor('../../games/harvest/game-project.json')).toStrictEqual([title, title])
      const [width, , isTitle] = (await probe.standsFor('../../games/zelda-like/game-project.json'))[0]
      expect([width !== 1920, isTitle]).toStrictEqual([true, false])
    })

    await it('fills a card with a title picture, whatever shape both have, and shows the whole of a map', async () => {
      for (const [width, height] of [
        [300, 60],
        [60, 180],
        [200, 100],
      ]) {
        for (const hasAccent of [true, false]) {
          const { edges, outside } = probe.onACard(width, height, true, hasAccent)
          expect([edges.every((grey) => grey > 0), outside]).toStrictEqual([true, 0])
        }
      }
      expect(probe.onACard(300, 60, false).edges.map((grey) => grey > 0)).toStrictEqual([false, true, false, true])
    })

    await it('is drawn anew when a sheet that was deleted is back', async () => {
      expect(await probe.drawnAnewWithItsSheet()).toBe(true)
    })

    await it('keeps the pictures of so many games, and no more', async () => {
      expect(probe.keptOfMany(52)).toStrictEqual({ left: 48, last: [6, 4, 48, 1] })
    })
  })
}
