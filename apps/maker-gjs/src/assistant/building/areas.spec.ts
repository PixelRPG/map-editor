import type { MapData, ZoneData, ZoneRun } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { type AreaChange, areasBetween, areasTakenBack } from './areas.ts'

const zone = (id: string, ...cells: ZoneRun[]): ZoneData => ({ id, name: id, cells })
const map = (...zones: ZoneData[]) =>
  ({ id: 'village', columns: 20, rows: 10, ...(zones.length > 0 ? { zones } : {}) }) as unknown as MapData
/** The one change between two, and what is left of it on a map of later. */
const back = (before: MapData, after: MapData, now: MapData) => {
  const [change] = areasBetween(before, after) as [AreaChange]
  return areasTakenBack([now], change) ? (now.zones ?? null) : false
}

export default async () => {
  await describe('areas that are taken back', async () => {
    const [before, after] = [
      map(zone('oven', [1, 2, 5]), zone('wood', [2, 0, 19])),
      map(zone('oven', [2, 2, 5]), zone('wood', [2, 0, 1], [2, 6, 19])),
    ]

    await it('have the tiles they had, and keep what somebody painted since', async () => {
      expect(back(before, after, structuredClone(after))).toStrictEqual(before.zones)
      const now = map(zone('oven', [2, 2, 5], [7, 0, 3]), zone('wood', [2, 0, 1], [2, 6, 19]))
      expect(back(before, after, now)).toStrictEqual([zone('oven', [1, 2, 5], [7, 0, 3]), zone('wood', [2, 0, 19])])
    })

    await it('stay where another one has their tiles by now, old or new', async () => {
      expect(back(before, after, map(zone('oven', [2, 2, 3]), zone('wood', [2, 4, 19])))).toBe(false)
      const others = structuredClone(after)
      others.zones?.push(zone('late', [1, 2, 2]))
      expect(back(before, after, others)).toBe(false)
    })

    await it('come and go with the map they were moved to, unless somebody made them larger there', async () => {
      const moved = map(zone('oven', [1, 2, 5]))
      expect(back(map(), moved, structuredClone(moved))).toBe(null)
      expect(back(map(), moved, map(zone('oven', [1, 2, 9])))).toBe(false)
      expect(back(moved, map(), map())).toStrictEqual(moved.zones)
    })

    await it('are not told of where the edge of the map cut them', async () => {
      const cut = { ...map(zone('wood', [2, 0, 9])), columns: 10 } as MapData
      expect(areasBetween(map(zone('wood', [2, 0, 19])), cut)).toStrictEqual([])
    })
  })
}
