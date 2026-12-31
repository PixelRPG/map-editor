import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { beyondTheEdge } from './beyond-the-edge.ts'
import { buildGameCheckup } from './game-checkup.model.ts'

type Place = readonly [x: number, y: number, ...components: object[]]

/** Who is told of these things on a map that begins left of and above (0,0). */
function beyond(things: Record<string, Place>, project: object = {}): string[] {
  const objectPlacements = Object.entries(things).map(([id, [tileX, tileY, ...components]]) => ({
    id,
    inline: { id, name: id, components },
    tileX,
    tileY,
  }))
  const maps = [{ id: 'cave', columns: 4, rows: 4, origin: { x: -2, y: -1 }, objectPlacements }] as unknown as MapData[]
  const input = { project: { entityLibrary: [], ...project } as unknown as GameProjectData, maps, characterIds: [] }
  return beyondTheEdge(input).map(({ name }) => name)
}

export default async () => {
  await describe('what stands beyond the edge of its map', async () => {
    await it('is told on every side, and nothing on the map is', async () => {
      const inside: Record<string, Place> = { a: [-2, -1], b: [1, 2] }
      expect(beyond(inside)).toStrictEqual([])
      expect(beyond({ ...inside, l: [-3, 0], t: [0, -2], r: [2, 0], d: [0, 3] })).toStrictEqual(['l', 't', 'r', 'd'])
    })

    await it('is no fault for whoever goes about, or begins without the hero', async () => {
      expect(beyond({ a: [9, 9, { type: 'npc-route', behavior: 'wander' }] })).toStrictEqual([])
      expect(beyond({ a: [9, 9, { type: 'hostile' }] })).toStrictEqual([])
      expect(beyond({ a: [9, 9, { type: 'trigger', on: 'map-enter' }] })).toStrictEqual([])
      expect(beyond({ a: [9, 9, { type: 'trigger', on: 'action-button' }] })).toStrictEqual(['a'])
    })

    await it('is no fault for somebody a step lets in, at any depth', async () => {
      const walk = { id: 'w', type: 'move-route', target: 'placement', targetPlacementId: 'a', route: [] }
      const ask = { id: 'i', type: 'ask', options: [{ id: 'o', label: 'Come in', actions: [walk] }] }
      const things: Record<string, Place> = { a: [9, 9], b: [9, 9] }
      expect(beyond(things, { routines: [{ id: 'r', name: 'r', actions: [ask] }] })).toStrictEqual(['b'])
    })

    await it('leaves out what is not in the Library any more', async () => {
      const objectPlacements = [{ id: 'a', defId: 'gone', tileX: 9, tileY: 9 }]
      const maps = [{ id: 'cave', columns: 4, rows: 4, objectPlacements }] as unknown as MapData[]
      const project = { entityLibrary: [] } as unknown as GameProjectData
      expect(beyondTheEdge({ project, maps, characterIds: [] })).toStrictEqual([])
    })

    await it('is a problem in the Checkup, which leads there', async () => {
      const rows = buildGameCheckup({
        maps: [{ id: 'cave', name: 'Cave' }],
        beyondTheEdge: [{ mapId: 'cave', placementId: 'a', name: 'Sign' }],
      }).filter(({ id }) => id === 'beyond-map')
      const link = { action: 'win.focus-placement', target: ['cave', 'a'] }
      const fact = { kind: 'beyond-map', name: 'Sign', mapName: 'Cave', others: 0 }
      expect(rows).toStrictEqual([{ id: 'beyond-map', fact, severity: 'problem', link }] as unknown as typeof rows)
    })
  })
}
