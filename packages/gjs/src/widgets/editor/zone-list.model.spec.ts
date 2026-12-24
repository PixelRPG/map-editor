import { describe, expect, it } from '@gjsify/unit'
import { zoneColour } from '@pixelrpg/engine'

import { zoneRows } from './zone-list.model.ts'

export default async () => {
  await describe('the rows of the Zones page', async () => {
    const zones = [
      {
        id: 'b',
        name: 'Pond',
        cells: [
          [0, 2, 4],
          [1, 0, 0],
        ],
      },
      { id: 'a', name: 'Forest', cells: [] },
    ] as const

    await it('keeps the order of the map, which gives each zone its colour', async () => {
      const rows = zoneRows(zones as never, null)
      expect(rows.map((row) => row.name)).toStrictEqual(['Pond', 'Forest'])
      expect(rows.map((row) => row.colour)).toStrictEqual([zoneColour(0), zoneColour(1)])
    })

    await it('counts the tiles of every run, both ends included', async () => {
      expect(zoneRows(zones as never, null).map((row) => row.tiles)).toStrictEqual([4, 0])
    })

    await it('marks the armed zone and no other', async () => {
      expect(zoneRows(zones as never, 'a').map((row) => row.armed)).toStrictEqual([false, true])
      expect(zoneRows(zones as never, 'gone').map((row) => row.armed)).toStrictEqual([false, false])
    })
  })
}
