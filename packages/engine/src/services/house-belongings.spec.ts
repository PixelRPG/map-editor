import { describe, expect, it } from '@gjsify/unit'

import type { ZoneData, ZoneRun } from '../types/data/index.ts'
import { looksWithHouse, withZonesMoved, zonesOfHouse } from './house-belongings.ts'

/** A house of 4x3. */
const HOUSE = { x: 4, y: 4, columns: 4, rows: 3 }
const box = (left: number, top: number, right: number, bottom: number): ZoneRun[] =>
  Array.from({ length: bottom - top + 1 }, (_, i) => [top + i, left, right] as const)
const zone = (id: string, cells: ZoneRun[]): ZoneData => ({ id, name: id, mood: 'night', cells })
const map = (id: string, zones: ZoneData[]) => ({ id, columns: 20, rows: 12, zones })
const ids = (zones: readonly ZoneData[]) => zones.map(({ id }) => id)

export default async () => {
  await describe('the areas of a house', async () => {
    await it('touch it and reach no further than one tile from it', async () => {
      const zones = [
        zone('within', box(5, 5, 6, 6)),
        zone('rim', box(3, 3, 8, 7)),
        zone('too wide', box(2, 4, 7, 6)),
        zone('beside it', box(8, 4, 8, 6)),
        zone('square', box(0, 0, 19, 11)),
      ]
      expect(ids(zonesOfHouse({ zones }, HOUSE))).toStrictEqual(['within', 'rim'])
      expect(zonesOfHouse({}, HOUSE)).toStrictEqual([])
    })

    await it('go along as a whole, before those that are there, and leave nothing behind', async () => {
      const here = map('village', [zone('bakery', box(4, 4, 7, 6)), zone('wood', box(10, 0, 19, 11))])
      const { from, to } = withZonesMoved(here, here, HOUSE, { x: 9, y: 4 })
      expect(from).toStrictEqual(to)
      expect(from[0]).toStrictEqual(zone('bakery', box(9, 4, 12, 6)))
      expect(from[1].cells).toStrictEqual([...box(10, 0, 19, 3), ...box(13, 4, 19, 6), ...box(10, 7, 19, 11)])
    })

    await it('are there twice after a copy, each with a name of its own', async () => {
      const here = map('village', [zone('bakery', box(4, 4, 7, 6)), zone('wood', box(10, 0, 19, 11))])
      const { to } = withZonesMoved(here, here, HOUSE, { x: 9, y: 4 }, 'copy')
      expect(to.map(({ id, name }) => `${id}: ${name}`)).toStrictEqual([
        'bakery: bakery',
        'wood: wood',
        'bakery-2: bakery 2',
      ])
      expect([to[0].cells, to[2].cells]).toStrictEqual([box(4, 4, 7, 6), box(9, 4, 12, 6)])
      const again = withZonesMoved(
        { ...here, zones: [...to] },
        { ...here, zones: [...to] },
        HOUSE,
        { x: 9, y: 8 },
        'copy',
      )
      expect(again.along[0].name).toBe('bakery 3')
    })

    await it('are cut at the edge of the map, and get a name of their own on another one', async () => {
      const village = map('village', [zone('bakery', box(3, 3, 8, 7))])
      const wood = map('wood', [zone('bakery', box(15, 9, 16, 9))])
      const { from, to } = withZonesMoved(village, wood, HOUSE, { x: 0, y: 0 })
      expect(from).toStrictEqual([])
      expect(ids(to)).toStrictEqual(['bakery', 'bakery-2'])
      expect(to[1].cells).toStrictEqual(box(0, 0, 4, 3))
    })
  })

  await describe('a camera that looks at a house', async () => {
    const at = (mapId: string, placementId = 'sign') => ({ mapId, placementId })
    const way = looksWithHouse({ mapId: 'village', area: HOUSE, to: { mapId: 'village', x: 9, y: 5 }, things: [] })

    await it('follows it, its roof too, and looks where it did beside it', async () => {
      const { isCertain, moved } = way([at('village')])
      expect(isCertain).toBe(true)
      expect(moved({ tileX: 4, tileY: 4 })).toStrictEqual({ tileX: 9, tileY: 5 })
      expect(moved({ tileX: 5, tileY: 7 })).toBe(null)
    })

    await it('is not certain where the list runs on another map too, and nothing to it where it never runs here', async () => {
      expect(way([at('village'), at('hall')]).isCertain).toBe(false)
      expect(way(null).isCertain).toBe(false)
      expect(way([at('hall')]).moved({ tileX: 4, tileY: 4 })).toBe(null)
    })

    await it('goes to another map only with a list that goes along', async () => {
      const away = looksWithHouse({
        ...{ mapId: 'village', area: HOUSE, to: { mapId: 'wood', x: 0, y: 0 } },
        things: [{ id: 'door' }],
      })
      expect(away([at('village', 'door')]).isCertain).toBe(true)
      expect(away([at('village', 'sign')]).isCertain).toBe(false)
    })
  })
}
