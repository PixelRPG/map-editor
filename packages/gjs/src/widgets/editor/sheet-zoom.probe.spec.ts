/** Near and far on a real sheet in a real scroller. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('near and far on a sheet of tiles', async () => {
    const probe = isGjs ? await import('./sheet-zoom.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: zooms a sheet')
      return
    }

    for (const isPage of [false, true]) {
      const where = isPage ? 'beside the map' : 'under Graphics'

      await it(`keeps the tile under the pointer where it is, ${where}`, async () => {
        const sheet = await probe.openSheet({ isPage })
        await sheet.scrollTo(900, 700)
        const tile = 16 * 60 + 21
        const before = sheet.placeOf(tile)
        const places: unknown[] = []
        for (const direction of [1, 1, -1, -1, -1] as const) {
          sheet.wheelOver(tile, direction)
          const atOnce = sheet.placeOf(tile)
          await sheet.settle()
          places.push([sheet.scale(), atOnce, sheet.placeOf(tile)])
        }
        sheet.close()
        expect(places).toStrictEqual([4, 5, 4, 3, 2].map((scale) => [scale, before, before]))
      })

      await it(`keeps it also when many steps come in one frame, ${where}`, async () => {
        const sheet = await probe.openSheet({ isPage })
        await sheet.scrollTo(900, 700)
        const tile = 16 * 60 + 21
        const before = sheet.placeOf(tile)
        sheet.wheelOver(tile, 1, 4)
        await sheet.settle()
        const wheeled = [sheet.scale(), sheet.placeOf(tile)]
        sheet.pinchOn(tile, [5, 4, 3, 2, 3, 4])
        await sheet.settle()
        const pinched = [sheet.scale(), sheet.placeOf(tile)]
        sheet.close()
        expect([wheeled, pinched]).toStrictEqual([
          [7, before],
          [4, before],
        ])
      })

      await it(`shows all of it as the smallest step, ${where}`, async () => {
        const sheet = await probe.openSheet({ isPage })
        sheet.zoom.showAll()
        const all = sheet.scale()
        sheet.zoom.step(-1)
        const smallest = sheet.scale()
        sheet.zoom.step(1)
        const next = sheet.scale()
        sheet.zoom.reset()
        const usual = sheet.scale()
        sheet.close()
        expect([all, smallest, next, usual]).toStrictEqual([1 / 3, 1 / 3, 1, 3])
      })
    }

    await it('goes by keys around the picked tile, and around the middle when that is out of sight', async () => {
      const sheet = await probe.openSheet()
      await sheet.scrollTo(900, 700)
      const tile = 16 * 60 + 21
      sheet.pick(tile)
      const before = sheet.placeOf(tile)
      sheet.zoom.step(1)
      await sheet.settle()
      const after = sheet.placeOf(tile)
      sheet.pick(0)
      const middle = sheet.middle()
      sheet.zoom.step(1)
      await sheet.settle()
      const same = sheet.middle().map((at, i) => Math.abs(at - middle[i]) <= 1)
      sheet.close()
      expect([after, same]).toStrictEqual([before, [true, true]])
    })

    await it('stays as it was chosen on the next sheet, and all of it in another width', async () => {
      const sheet = await probe.openSheet()
      sheet.zoom.step(1)
      await sheet.show(30, 30)
      const next = sheet.scale()
      // So flat that its width decides, not its height.
      await sheet.show(60, 10)
      sheet.zoom.showAll()
      const all = sheet.scale()
      await sheet.setWidth(500)
      const wider = sheet.scale()
      sheet.close()
      expect([next, all, wider]).toStrictEqual([4, 1 / 3, 1 / 2])
    })
  })
}
