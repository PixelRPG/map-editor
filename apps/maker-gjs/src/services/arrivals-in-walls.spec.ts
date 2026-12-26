import { describe, expect, it } from '@gjsify/unit'
import type { MapResource } from '@pixelrpg/engine'
import { arrivalsInWalls } from './arrivals-in-walls.ts'
import { buildGameCheckup } from './game-checkup.model.ts'

const set = {
  data: {
    sprites: [
      { id: 1, solid: true },
      { id: 2, solid: true, colliders: [{ type: 'circle', x: 8, y: 8, radius: 3 }] },
    ],
  },
}
const sprites = [
  { x: 3, y: 3, spriteSetId: 's', spriteId: 1 },
  { x: 4, y: 3, spriteSetId: 's', spriteId: 2 },
]
const house = {
  mapData: { columns: 9, rows: 9, layers: [{ id: 'l', sprites }] },
  tileMaps: () => [],
  getSpriteSetResource: () => set,
} as unknown as MapResource

const door = (placementId: string, tx: number, to: string | null = 'house') => ({
  from: 'village',
  to,
  tx,
  ty: 3,
  placementId,
  label: `Door ${placementId}`,
})

export default async () => {
  await describe('doors that end in a wall', async () => {
    await it('finds them, and leaves a trunk, free ground and a door to nowhere alone', async () => {
      const doors = [door('a', 3), door('b', 4), door('c', 5), door('d', 3, null), door('e', 3, 'gone')]
      expect(arrivalsInWalls(doors, new Map([['house', house]]))).toStrictEqual([
        { mapId: 'village', placementId: 'a', name: 'Door a', isForEver: false },
      ])
    })

    await it('says for ever only where the map is solid all over and no door leads away', async () => {
      const all = Array.from({ length: 81 }, (_, i) => ({
        x: i % 9,
        y: Math.floor(i / 9),
        spriteSetId: 's',
        spriteId: 1,
      }))
      const lake = {
        ...house,
        mapData: { ...house.mapData, layers: [{ id: 'l', sprites: all }] },
      } as unknown as MapResource
      const maps = new Map([['house', lake]])
      const isForEver = (doors: Parameters<typeof arrivalsInWalls>[0]) =>
        arrivalsInWalls(doors, maps).map((found) => found.isForEver)
      expect(isForEver([door('a', 3)])).toStrictEqual([true])
      expect(isForEver([door('a', 3), { ...door('b', 3, 'village'), from: 'house' }])).toStrictEqual([false])
    })

    await it('is one problem in the Checkup, which leads to every door', async () => {
      const found = ['a', 'b'].map((placementId) => ({ mapId: 'village', placementId, name: 'Door', isForEver: true }))
      const maps = [{ id: 'village', name: 'Village' }]
      const rows = buildGameCheckup({ playerActorId: 'h', startMapId: 'village', maps, arrivalsInWalls: found })
      const way = (door: string) => ({ action: 'win.focus-placement' as const, target: ['village', door] as const })
      const door = { ownerKind: 'thing', ownerName: 'Door', mapName: 'Village' }
      expect(rows).toStrictEqual([
        {
          id: 'arrives-in-wall',
          fact: { kind: 'arrives-in-wall', name: 'Door', mapName: 'Village', others: 1, isForEver: true },
          severity: 'problem',
          link: way('a'),
          places: [
            { ...door, link: way('a') },
            { ...door, link: way('b') },
          ],
        },
      ])
      const free = found.map((door) => ({ ...door, isForEver: false }))
      const [hint] = buildGameCheckup({ playerActorId: 'h', startMapId: 'village', maps, arrivalsInWalls: free })
      expect([hint.id, hint.severity]).toStrictEqual(['arrives-in-wall-for-now', 'hint'])
    })
  })
}
