/** The tiles of "New map": what each is about, on every screen. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

const SIZES = [
  [360, 640],
  [720, 480],
  [1280, 800],
] as const

export default async () => {
  await describe('the tiles of "New map"', async () => {
    const probe = isGjs ? await import('./new-map.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the tiles of a new map')
      return
    }

    await it('have the picture of their card', async () => {
      expect(probe.packs().length).toBe(7)
      expect(probe.withoutCover()).toStrictEqual([])
    })

    await it('are none for a pack that has things alone, and no ground', async () => {
      expect(probe.packsWithoutGround()).toStrictEqual(['extras'])
    })

    const looks = SIZES.flatMap((size) => [1, 1.5].map((letters) => ({ size, letters })))
    for (const { size, letters } of looks) {
      await it(`stand in rows with Create in sight at ${size.join(' × ')}, letters × ${letters}`, async () => {
        const dialog = await probe.openNewMap(size, undefined, letters)
        expect([dialog.rows(), dialog.areWithin(), dialog.haveCovers()]).toStrictEqual([[3, 3], true, true])
        expect(dialog.isCreateInSight()).toBe(true)
        expect(dialog.more()).toBe(true)
        expect([dialog.rows(), dialog.isCreateInSight()]).toStrictEqual([[3, 3, 1], true])
        dialog.close()
      })
    }

    await it('have floors whose names lie free of the bar below them', async () => {
      const dialog = await probe.openNewMap([360, 640])
      expect(dialog.roomBelowFloors() >= 12).toBe(true)
      dialog.close()
    })

    await it('show the picked one, also where it is the last', async () => {
      const dialog = await probe.openNewMap([360, 640], probe.packs().at(-1))
      expect([dialog.rows(), dialog.more()]).toStrictEqual([[3, 3, 1], false])
      dialog.close()
    })

    await it('are one for all that somebody drew, and the floor names the sheet it is on', async () => {
      const paintable = null as never
      const floors = [
        { spriteSetId: 'own-drawings-32', spriteId: 4, name: 'Moss', paintable },
        { spriteSetId: 'own-drawings', spriteId: 1, name: 'Sand', paintable },
      ]
      const own = {
        id: 'own-drawings',
        name: 'Own drawings',
        sheet: null,
        floors,
        beside: ['own-drawings-32', 'own-pieces'],
      }
      // The open map paints with one of its other sheets: it is chosen all the same.
      const dialog = await probe.openNewMap([360, 640], 'own-pieces', 1, [
        { ...own, id: 'forest', floors: [], beside: [] },
        own,
      ])
      expect(dialog.floors()).toStrictEqual(['Empty', 'Moss', 'Sand'])
      const { ground, beside } = dialog.create('Moss') ?? {}
      expect([ground, beside]).toStrictEqual([
        { spriteSetId: 'own-drawings-32', floorSpriteId: 4 },
        ['own-drawings', 'own-pieces'],
      ])
      dialog.close()
    })

    await it('are what the map is painted with, on the ground they declare', async () => {
      const dialog = await probe.openNewMap([360, 640])
      expect(dialog.pick('Forest')?.ground).toStrictEqual({ spriteSetId: 'forest', floorSpriteId: 199 })
      dialog.close()
    })
  })
}
