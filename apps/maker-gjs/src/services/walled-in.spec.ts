import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapResource } from '@pixelrpg/engine'
import { buildGameCheckup } from './game-checkup.model.ts'
import { type WalledIn, walledIn } from './walled-in.ts'

const WALL = 1
const TRUNK = 2
const LAKE = 3
const sheet = {
  data: {
    sprites: [
      { id: WALL, solid: true },
      { id: TRUNK, solid: true, colliders: [{ type: 'circle', radius: 3 }] },
      { id: LAKE, solid: true, tileProperties: { walkable: true, surface: 'water', swimmable: true } },
    ],
  },
}

const trigger = (on: string) => ({ type: 'trigger', on })
const open = [{ id: 'open', when: { flag: 'open' }, components: [{ type: 'collision', blocking: false }] }]
const library = [
  { id: 'gate', name: 'Gate', components: [{ type: 'collision' }, trigger('action-button')], states: open },
  {
    id: 'door',
    name: 'Door',
    components: [{ type: 'collision' }, trigger('action-button'), { type: 'teleport', targetMapId: 'house' }],
    states: open,
  },
  { id: 'hidden', name: 'Hidden door', components: [trigger('walk-onto'), { type: 'teleport', targetMapId: 'house' }] },
  { id: 'chest', name: 'Chest', components: [{ type: 'collision' }, trigger('action-button')] },
] as unknown as EntityDefinition[]

/** A map drawn with letters: `#` wall, `t` trunk, `~` water, `.` free; what stands there comes separately. */
function village(rows: string[], ...things: [defId: string, x: number, y: number][]): MapResource {
  const sprites = rows.flatMap((row, y) =>
    [...row].flatMap((letter, x) => {
      const spriteId = { '#': WALL, t: TRUNK, '~': LAKE }[letter]
      return spriteId ? [{ x, y, spriteSetId: 's', spriteId }] : []
    }),
  )
  const objectPlacements = things.map(([defId, tileX, tileY], i) => ({ id: `${defId}${i}`, defId, tileX, tileY }))
  return {
    mapData: {
      id: 'village',
      columns: rows[0].length,
      rows: rows.length,
      layers: [{ id: 'l', visible: true, sprites }],
      objectPlacements,
    },
    tileMaps: () => [],
    getTileMapForLayer: () => undefined,
    getSpriteSetResource: () => sheet,
  } as unknown as MapResource
}

const found = (map: MapResource) =>
  walledIn({ entityLibrary: library }, [map]).map(({ placementId, walled }) => `${placementId} ${walled}`)

export default async () => {
  await describe('gates and doors behind walls', async () => {
    await it('finds a gate with walls all around it, and not one in a row of trees', async () => {
      expect(found(village(['.#.', '###', '.#.'], ['gate', 1, 1]))).toStrictEqual(['gate0 around'])
      expect(found(village(['.#.', '.#.', '.#.'], ['gate', 1, 1]))).toStrictEqual([])
    })

    await it('finds a gate one cannot come out of on the other side', async () => {
      expect(found(village(['.#.', '.##', '.#.'], ['gate', 1, 1]))).toStrictEqual(['gate0 behind'])
      // The edge of the map is a wall.
      expect(found(village(['.#', '..', '.#'], ['gate', 1, 1]))).toStrictEqual(['gate0 behind'])
    })

    await it('lets a door in the wall of a house be, for it leads on by itself', async () => {
      expect(found(village(['###', '###', '...'], ['door', 1, 1]))).toStrictEqual([])
      expect(found(village(['###', '###', '###'], ['door', 1, 1]))).toStrictEqual(['door0 around'])
    })

    await it('finds a hidden door on a wall, which nobody can step on', async () => {
      expect(found(village(['...', '.#.', '...'], ['hidden', 1, 1]))).toStrictEqual(['hidden0 under'])
      expect(found(village(['...', '...', '...'], ['hidden', 1, 1]))).toStrictEqual([])
    })

    await it('takes a trunk, water one can swim in and the gate beside it for free', async () => {
      expect(found(village(['.#.', 't#~', '.#.'], ['gate', 1, 1]))).toStrictEqual([])
      expect(found(village(['####', '.##.', '####'], ['gate', 1, 1], ['gate', 2, 1]))).toStrictEqual([])
    })

    await it('says nothing about a chest, and nothing about a gate beyond the edge', async () => {
      expect(found(village(['###', '###', '###'], ['chest', 1, 1]))).toStrictEqual([])
      expect(found(village(['...'], ['gate', 9, 9]))).toStrictEqual([])
    })

    await it('is a row for each reason, which leads to every one of them', async () => {
      const one = (placementId: string, walled: WalledIn['walled']): WalledIn => ({
        mapId: 'village',
        placementId,
        name: 'Gate',
        walled,
      })
      const maps = [{ id: 'village', name: 'Village' }]
      const rows = buildGameCheckup({
        playerActorId: 'h',
        startMapId: 'village',
        maps,
        walledIn: [one('a', 'around'), one('b', 'behind'), one('c', 'around')],
      })
      const link = (id: string) => ({ action: 'win.focus-placement' as const, target: ['village', id] as const })
      const place = { ownerKind: 'thing', ownerName: 'Gate', mapName: 'Village' }
      const fact = { kind: 'walled-in', name: 'Gate', mapName: 'Village' }
      expect(rows).toStrictEqual([
        {
          id: 'walled-in:around',
          fact: { ...fact, walled: 'around', others: 1 },
          severity: 'problem',
          link: link('a'),
          places: [
            { ...place, link: link('a') },
            { ...place, link: link('c') },
          ],
        },
        { id: 'walled-in:behind', fact: { ...fact, walled: 'behind', others: 0 }, severity: 'hint', link: link('b') },
      ])
    })
  })
}
