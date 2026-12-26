import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapResource } from '@pixelrpg/engine'
import { doorRoom, standingRoom, wayBackOf } from './door-sides.ts'

const kind = (id: string, ...components: object[]) => ({ id, name: id, components }) as unknown as EntityDefinition
const CHEST = kind('chest', { type: 'collision' })
const OPEN_GATE = kind('gate', { type: 'collision', blocking: false })
const TRAP = kind('trap', { type: 'trigger', on: 'walk-onto' })
const DOOR = kind('door', { type: 'trigger', on: 'action-button' })
const LIBRARY = [CHEST, OPEN_GATE, TRAP, DOOR]

/** A field with a wall at 4,5 and `things` on their tiles. */
function field(things: Record<string, string> = {}): MapResource {
  const mapData = {
    columns: 9,
    rows: 9,
    layers: [{ id: 'l', sprites: [{ x: 4, y: 5, spriteSetId: 's', spriteId: 1 }] }],
    objectPlacements: Object.entries(things).map(([at, defId]) => {
      const [tileX, tileY] = at.split(',').map(Number)
      return { id: at, layerId: 'l', tileX, tileY, defId }
    }),
  }
  const set = { data: { sprites: [{ id: 1, solid: true }] } }
  return { mapData, tileMaps: () => [], getSpriteSetResource: () => set } as unknown as MapResource
}

const at = { x: 5, y: 5 }

export default async () => {
  await describe('the room beside a door', async () => {
    await it('lets nobody stand in a wall, in a solid thing or on what goes off underfoot', async () => {
      const room = standingRoom(field({ '6,5': 'chest', '5,4': 'gate', '5,6': 'trap' }), LIBRARY, at)
      expect(room.fits({ x: 4, y: 5 })).toBe(false)
      expect(room.fits({ x: 6, y: 5 })).toBe(false)
      expect(room.fits({ x: 5, y: 6 })).toBe(false)
      expect(room.fits({ x: 5, y: 4 })).toBe(true)
      expect(room.bounds).toStrictEqual({ columns: 9, rows: 9 })
    })

    await it('takes a door one presses in a wall, and one to walk onto only outside', async () => {
      const map = field({ '6,5': 'gate' })
      expect(doorRoom(map, LIBRARY, at, DOOR).fits({ x: 4, y: 5 })).toBe(true)
      expect(doorRoom(map, LIBRARY, at, TRAP).fits({ x: 4, y: 5 })).toBe(false)
      expect(doorRoom(map, LIBRARY, at, TRAP).fits({ x: 5, y: 6 })).toBe(true)
      // Two things on one tile hide each other, solid or not.
      expect(doorRoom(map, LIBRARY, at, DOOR).fits({ x: 6, y: 5 })).toBe(false)
    })

    await it('knows the way back the app has laid, and leaves one alone that somebody put there', async () => {
      const teleport = { type: 'teleport', targetMapId: 'village', targetTileX: 9, targetTileY: 6 }
      const lying = (tileX: number, more: object) => ({ id: `at-${tileX}`, layerId: 'l', tileX, tileY: 4, ...more })
      const way = (to: object = {}) => ({ inline: kind('way', { ...teleport, ...to }) })
      const cave = (...objectPlacements: object[]) => ({ mapData: { id: 'cave', objectPlacements } }) as MapResource
      const door = { mapId: 'village', tile: { x: 9, y: 5 }, teleport: { targetTileX: 3, targetTileY: 3 } }
      const found = (...things: object[]) => wayBackOf(door, cave(...things))?.placement.id ?? null
      expect(found(lying(3, way()))).toBe('at-3')
      expect(wayBackOf(door, cave(lying(3, way())))?.mapId).toBe('cave')
      // Too far from the arrival, to another map, to another door, and one of the library.
      expect(found(lying(5, way()), lying(3, way({ targetMapId: 'hill' })), lying(3, way({ targetTileX: 2 })))).toBe(
        null,
      )
      expect(found(lying(3, { defId: 'door' }))).toBe(null)
      expect(wayBackOf({ ...door, teleport: {} }, cave(lying(3, way())))).toBe(null)
    })
  })
}
