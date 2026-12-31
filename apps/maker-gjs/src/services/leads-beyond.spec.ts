import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { buildGameCheckup } from './game-checkup.model.ts'
import { leadBeyond } from './leads-beyond.ts'

const to = (targetTileX: number, targetTileY: number, targetMapId = 'cave') => ({
  type: 'teleport',
  targetMapId,
  targetTileX,
  targetTileY,
})
const step = (...list: object[]) => ({ type: 'actions', actions: list.map((one, i) => ({ id: `s${i}`, ...one })) })

/** Who leads beyond an edge in a game with these things on its first map. The cave begins left of and above (0,0). */
function beyond(things: Record<string, object>, project: object = {}): string[] {
  const objectPlacements = Object.entries(things).map(([id, component]) => ({
    id,
    inline: { id, name: id, components: [component] },
    tileX: 0,
    tileY: 0,
  }))
  const maps = [
    { id: 'yard', name: 'Yard', columns: 9, rows: 9, objectPlacements },
    { id: 'cave', name: 'Cave', columns: 4, rows: 4, origin: { x: -2, y: -1 }, objectPlacements: [] },
  ] as unknown as MapData[]
  const data = { maps: maps.map(({ id }) => ({ id })), entityLibrary: [], ...project } as unknown as GameProjectData
  return leadBeyond({ project: data, maps, characterIds: [] }).map(({ ownerName }) => ownerName)
}

export default async () => {
  await describe('what leads beyond the edge of a map', async () => {
    await it('is a door or a step to a place the map does not have', async () => {
      const inside = { a: to(-2, -1), b: to(1, 2), c: step(to(0, 0)) }
      expect(beyond(inside)).toStrictEqual([])
      const ask = { type: 'ask', options: [{ id: 'o', label: 'Go', actions: [{ id: 't', ...to(2, 0) }] }] }
      expect(beyond({ ...inside, d: to(2, 0), e: to(0, -2), f: step(ask), g: step(to(0, 3)) })).toStrictEqual([
        ...['d', 'e', 'f', 'g'],
      ])
    })

    await it('is a scene as well, once somebody runs it', async () => {
      const routines = [{ id: 'r', name: 'Fall', actions: [{ id: 't', ...to(9, 9) }] }]
      expect(beyond({}, { routines })).toStrictEqual([])
      expect(beyond({ a: step({ type: 'call-routine', routineId: 'r' }) }, { routines })).toStrictEqual(['Fall'])
    })

    await it('says nothing of a map that is gone, or a place nobody chose yet', async () => {
      expect(beyond({ a: to(99, 99, 'gone'), b: { type: 'teleport', targetMapId: 'cave' } })).toStrictEqual([])
    })

    await it('is a problem in the Checkup, which leads there', async () => {
      const link = { action: 'win.focus-placement', target: ['yard', 'a'] } as const
      const owner = { ownerKind: 'thing', ownerName: 'a', mapName: 'Yard', link } as const
      const rows = buildGameCheckup({ leadBeyond: [owner] }).filter(({ id }) => id === 'leads-beyond')
      expect(rows).toStrictEqual([
        { id: 'leads-beyond', fact: { kind: 'leads-beyond', owner, others: 0 }, severity: 'problem', link },
      ])
    })
  })
}
