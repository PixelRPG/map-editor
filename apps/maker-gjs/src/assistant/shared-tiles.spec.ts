import type { Condition } from '@pixelrpg/engine'
import { ThingRole } from '@pixelrpg/engine/stage'
import { describe, expect, it } from '@gjsify/unit'

import type { ThingThere } from './game-facts.ts'
import { sharedTileLines } from './shared-tiles.ts'

const LATE: Condition = { type: 'flag-is', flag: 'late' }
const EARLY: Condition = { type: 'flag-is', flag: 'late', equals: false }

/** Somebody on row 5 of the village. */
const one = (name: string, x: number, when?: Condition, role = ThingRole.Talks) =>
  ({ map: { id: 'village' }, placementId: `p-${name}`, name, x, y: 5, role, when }) as unknown as ThingThere

const told = (things: ThingThere[], away: string[], map = 'village') =>
  sharedTileLines(
    {
      ...{ map, area: { x: 0, y: 0, columns: 30, rows: 10 } },
      away: away.map((name) => ({ id: `p-${name}`, name, x: 0, y: 5, how: null })),
    },
    things,
  )

export default async () => {
  await describe('tiles more than one is put on', async () => {
    await it('tells all of them with when each is there', async () => {
      expect(told([one('Ada', 3, EARLY), one('Bo', 3, LATE), one('Cy', 4)], ['Bo'])).toStrictEqual([
        'More than one is put on these tiles, each at its time:',
        '3,5: Ada [p-Ada], there now, only while not late | Bo [p-Bo], only while late',
      ])
    })

    await it('says nothing of who is there together, of scenery, and of another map', async () => {
      expect(told([one('Ada', 3), one('Cup', 3)], [])).toStrictEqual([])
      expect(told([one('Ada', 3), one('Lamp light', 3, LATE, ThingRole.Scenery)], ['Lamp light'])).toStrictEqual([])
      expect(told([one('Ada', 3), one('Bo', 3, LATE)], ['Bo'], 'inn')).toStrictEqual([])
    })

    await it('tells of so many tiles, and how many more there are', async () => {
      const things = Array.from({ length: 14 }, (_, x) => [one(`a${x}`, x), one(`b${x}`, x, LATE)]).flat()
      const lines = told(
        things,
        things.filter(({ when }) => when).map(({ name }) => name),
      )
      expect(lines.length).toBe(14)
      expect(lines.at(-1)).toBe('And 2 more such tiles; look at a part.')
    })
  })
}
