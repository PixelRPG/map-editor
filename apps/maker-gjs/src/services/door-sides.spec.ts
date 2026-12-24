import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapResource } from '@pixelrpg/engine'
import { doorRoom, standingRoom } from './door-sides.ts'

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
  })
}
