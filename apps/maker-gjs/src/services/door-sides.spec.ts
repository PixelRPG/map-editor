import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, MapData, MapResource, ObjectPlacement } from '@pixelrpg/engine'
import { doorLeftBehind, doorRoom, doorTo, standingRoom, wayBackOf } from './door-sides.ts'

const kind = (id: string, ...components: object[]) => ({ id, name: id, components }) as unknown as EntityDefinition
const CHEST = kind('chest', { type: 'collision' })
const OPEN_GATE = kind('gate', { type: 'collision', blocking: false })
const TRAP = kind('trap', { type: 'trigger', on: 'walk-onto' })
const DOOR = kind('door', { type: 'trigger', on: 'action-button' })
const LAMP = kind('lamp', { type: 'trigger', on: 'near' })
const LIBRARY = [CHEST, OPEN_GATE, TRAP, DOOR, LAMP]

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

    await it('is there where something only waits for a hero to come near', async () => {
      expect(standingRoom(field({ '6,5': 'lamp' }), LIBRARY, at).fits({ x: 6, y: 5 })).toBe(true)
    })

    await it('takes a door one presses in a wall, and one to walk onto only outside', async () => {
      const map = field({ '6,5': 'gate' })
      expect(doorRoom(map, LIBRARY, at, DOOR).fits({ x: 4, y: 5 })).toBe(true)
      expect(doorRoom(map, LIBRARY, at, TRAP).fits({ x: 4, y: 5 })).toBe(false)
      expect(doorRoom(map, LIBRARY, at, TRAP).fits({ x: 5, y: 6 })).toBe(true)
      // Two things on one tile hide each other, solid or not.
      expect(doorRoom(map, LIBRARY, at, DOOR).fits({ x: 6, y: 5 })).toBe(false)
    })

    await describe('a door that leads to a map', async () => {
      const door = (id: string, targetMapId?: string, targetTileX?: number) => ({
        ...{ id, layerId: 'l', tileX: 1, tileY: 1, defId: 'way' },
        overrides: { components: [{ type: 'teleport', targetMapId, targetTileX, targetTileY: 2 }] },
      })
      const library = [kind('way', { type: 'teleport' }), CHEST]
      const on = (id: string, ...objectPlacements: object[]) => ({ mapData: { id, objectPlacements } }) as MapResource
      const found = (map: MapResource, without?: string) => doorTo('village', map, library, without)

      await it('is any, whoever put it there and wherever it leads', async () => {
        const chest = { ...door('c', 'village', 3), defId: 'chest', overrides: undefined }
        const map = on('cave', chest, door('a', 'hill', 3), door('b', 'village', 17))
        expect(found(map)?.placement.id).toBe('b')
        expect(found(map)?.name).toBe('way')
      })

      await it('is none that goes nowhere yet or is about to go, and none on the map itself', async () => {
        expect(found(on('cave', door('a', 'village'), door('b')))).toBe(null)
        expect(found(on('cave', door('a', 'village', 3)), 'a')).toBe(null)
        expect(found(on('village', door('a', 'village', 3)))).toBe(null)
      })
    })

    await describe('a door whose other door was deleted', async () => {
      const door = (id: string, tileX: number, targetMapId: string, targetTileX: number) =>
        ({
          ...{ id, layerId: 'l', tileX, tileY: 1, defId: 'way' },
          overrides: { components: [{ type: 'teleport', targetMapId, targetTileX, targetTileY: 1 }] },
        }) as unknown as ObjectPlacement
      const library = [kind('way', { type: 'teleport' })]
      const map = (id: string, ...objectPlacements: ObjectPlacement[]) => ({ id, objectPlacements }) as MapData
      const gone = { mapId: 'wood', placement: door('house', 3, 'room', 4) }
      const wayOut = door('out', 5, 'wood', 4)
      const left = (...maps: MapData[]) => doorLeftBehind(gone, maps, library)

      await it('is the way out of the house that led to where it stood', async () => {
        const far = door('far', 5, 'wood', 12)
        expect(left(map('wood'), map('room', far, wayOut))).toStrictEqual({ mapId: 'room', placement: wayOut })
        // A stair on one map: its other end.
        const stair = { mapId: 'wood', placement: door('up', 3, 'wood', 10) }
        const other = door('down', 10, 'wood', 3)
        expect(doorLeftBehind(stair, [map('wood', other)], library)?.placement).toBe(other)
      })

      await it('is none that was made one way, and none that another door leads to as well', async () => {
        expect(left(map('wood'), map('room', door('one-way', 5, 'wood', 12)))).toBe(null)
        expect(left(map('wood'), map('room', door('elsewhere', 5, 'hill', 4)))).toBe(null)
        expect(left(map('wood'), map('room'))).toBe(null)
        // An entrance two tiles wide has one door out.
        expect(left(map('wood', door('beside', 4, 'room', 4)), map('room', wayOut))).toBe(null)
      })
    })

    await describe('the way back of a door', async () => {
      const looks = { type: 'visual', spriteSetId: 's', spriteId: 1 }
      const leads = (targetMapId: string, targetTileX: number, targetTileY: number) => ({
        type: 'teleport',
        ...{ targetMapId, targetTileX, targetTileY },
      })
      const library = kind('door', looks, leads('cave', 3, 3))
      const door = {
        ...{ mapId: 'village', tile: { x: 9, y: 5 }, definition: library, libraryId: 'door' },
        teleport: { targetTileX: 3, targetTileY: 3 },
      }
      /** As the flow and the engine leave it on the map: with the id of the placement. */
      const laid = (id: string, tileX = 3, to = leads('village', 9, 6), look: object = looks) => ({
        ...{ id, layerId: 'l', tileX, tileY: 4 },
        inline: { ...library, id, components: kind(id, look, to).components },
      })
      const cave = (...objectPlacements: object[]) => ({ mapData: { id: 'cave', objectPlacements } }) as MapResource
      const found = (...things: object[]) => wayBackOf(door, cave(...things))?.placement.id ?? null

      await it('is the one the app has laid', async () => {
        expect(found({ ...laid('a'), inline: undefined, defId: 'door' }, laid('b'))).toBe('b')
        expect(wayBackOf(door, cave(laid('b')))?.mapId).toBe('cave')
        expect(wayBackOf({ ...door, teleport: {} }, cave(laid('b')))).toBe(null)
      })

      await it('is none too far away, to another map or to another door', async () => {
        const [far, elsewhere] = [laid('a', 5), laid('b', 3, leads('hill', 9, 6))]
        expect(found(far, elsewhere, laid('c', 3, leads('village', 2, 6)))).toBe(null)
      })

      await it('is none that somebody made, changed or has twice, nor of a door that is not from the library', async () => {
        const mine = laid('a')
        expect(found({ ...mine, inline: { ...mine.inline, id: 'my-door' } })).toBe(null)
        expect(found({ ...mine, overrides: { name: 'Mine' } })).toBe(null)
        expect(found(laid('a', 3, undefined, { ...looks, spriteId: 2 }))).toBe(null)
        expect(found(laid('a'), laid('b'))).toBe(null)
        // As the doors of the example game: both carry their own definition.
        expect(wayBackOf({ ...door, libraryId: null }, cave(mine))).toBe(null)
      })
    })
  })
}
