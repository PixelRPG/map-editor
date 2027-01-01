import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import {
  type BuildingSize,
  buildingStamp,
  type EntityDefinition,
  freeArrival,
  type MapData,
  MapFormat,
  type MapResource,
  type SpriteSetData,
} from '@pixelrpg/engine'

import { wayBackOf } from './door-sides.ts'
import { ROOMS, readyMadeStamp } from './ready-made.ts'
import { isSameRoom, roomFor, roomMap } from './room-behind.ts'
import { planOf, STARTER_BUILDINGS } from './starter-buildings.ts'

const STARTER = JSON.parse(
  new TextDecoder().decode(readFileSync('../../games/blank-starter/spritesets/roguelike.json')),
) as SpriteSetData
const byId = new Map(STARTER.sprites.map((sprite) => [sprite.id, sprite]))

const DOOR: EntityDefinition = {
  id: 'door',
  name: 'Door',
  components: [
    { type: 'visual', spriteSetId: 'roguelike', spriteId: 152 },
    { type: 'trigger', on: 'action-button' },
    { type: 'teleport', targetMapId: '', label: 'Home' },
  ],
}

/** A map as the engine has it, with nothing to look up but its tiles. */
const live = (mapData: MapData) =>
  ({
    mapData,
    tileMaps: () => [],
    syncShadowToMapData: () => {},
    getSpriteSetResource: () => ({ data: STARTER }),
  }) as unknown as MapResource

/** The building `id` in a size and with one colour for all of it. */
function houseOf(id: string, size?: BuildingSize, colour = 0) {
  const building = STARTER_BUILDINGS.find((one) => one.id === id)
  const planned = building && planOf(building, STARTER)
  if (!planned) return null
  const colours = planned.parts.map((part) => Math.min(colour, part.colours.length - 1))
  return buildingStamp({ plan: planned.plan, spriteSetId: STARTER.id, doorId: 'door', colours }, size)
}

/** A map with the ready-made thing `id`, or the house in `stamp`, two tiles from its corner. */
function village(id: string, stamp = houseOf(id) ?? thingOf(id)): MapResource {
  const sprites = stamp.piece.layers[0].cells.flatMap((stack, index) =>
    stack.map((tile) => ({ x: 2 + (index % stamp.columns), y: 2 + Math.floor(index / stamp.columns), ...tile })),
  )
  return live({ id: 'village', columns: 20, rows: 20, layers: [{ id: 'l', sprites }] } as unknown as MapData)
}

function thingOf(id: string) {
  const made = ROOMS.find((one) => one.id === id)
  const stamp = made && readyMadeStamp(made, STARTER)
  if (!stamp) throw new Error(`no ${id}`)
  return stamp
}

function built(index: number): MapData {
  const room = ROOMS[index]
  const stamp = readyMadeStamp({ tiles: room.tiles }, STARTER)
  if (!stamp) throw new Error(`no ${room.id}`)
  return roomMap(
    { room, stamp, belongs: true },
    { definition: DOOR, mapId: 'village', out: { tile: { x: 5, y: 9 }, facing: 'down' } },
    { id: 'inside', name: 'Inside', slot: { x: 1, y: 2 }, layerName: 'Ground' },
  )
}

export default async () => {
  await describe('the ready-made rooms', async () => {
    await it('are closed all around but for the door, with room to walk from it', async () => {
      for (const [index, room] of ROOMS.entries()) {
        const map = built(index)
        const solid = new Set(
          map.layers[0].sprites?.flatMap(({ x, y, spriteId }) => (byId.get(spriteId)?.solid ? [`${x},${y}`] : [])),
        )
        const cells = Array.from({ length: map.columns * map.rows }, (_, i) => ({
          x: i % map.columns,
          y: Math.floor(i / map.columns),
        }))
        const open = cells.filter(({ x, y }) => !solid.has(`${x},${y}`))
        const edge = open.filter(({ x, y }) => x === 0 || y === 0 || x === map.columns - 1 || y === map.rows - 1)
        expect(edge).toStrictEqual([room.door])
        expect(Math.abs(room.arrival.x - room.door.x) + Math.abs(room.arrival.y - room.door.y)).toBe(1)
        // Every free tile can be walked to: nothing of the furniture shuts one off.
        const reached = [{ ...room.arrival }]
        for (const { x, y } of reached) {
          const next = open.filter((to) => Math.abs(to.x - x) + Math.abs(to.y - y) === 1)
          reached.push(...next.filter((to) => !reached.some((at) => at.x === to.x && at.y === to.y)))
        }
        expect(reached.length).toBe(open.length)
        expect(open.length).toBeGreaterThan(20)
        expect(freeArrival(live(map), [], room.arrival)).toStrictEqual(room.arrival)
      }
    })

    await it('have ground on every tile and are maps the game can open', async () => {
      for (const index of ROOMS.keys()) {
        const map = built(index)
        MapFormat.validate(map)
        const { floor } = map
        const ground = map.layers[0].sprites?.filter(({ spriteId }) => spriteId === floor?.spriteId) ?? []
        expect(ground.length).toBe(map.columns * map.rows)
        expect(ground.every(({ spriteId }) => !byId.get(spriteId)?.solid)).toBe(true)
      }
    })
  })

  await describe('the room behind a door', async () => {
    await it('is the one that fits what is around the door', async () => {
      const found = (id: string, x: number, y: number) => {
        const offer = roomFor(village(id), { x, y }, STARTER)
        return [offer?.room.id, offer?.belongs]
      }
      for (const { id, inside } of STARTER_BUILDINGS) {
        for (const size of [undefined, { columns: 8, rows: 9 }]) {
          for (const colour of [0, 1, 2, 3]) {
            const house = houseOf(id, size, colour)
            const [door] = house?.piece.things ?? []
            // A market stall leads nowhere, and a door of a room leads out.
            if (!door || inside) continue
            const offer = roomFor(village(id, house ?? undefined), { x: 2 + door.x, y: 2 + door.y }, STARTER)
            expect([id, colour, offer?.room.id, offer?.belongs]).toStrictEqual([id, colour, 'room-house', true])
          }
        }
      }
      // In its back wall and among its rocks, in every colour.
      for (const colour of [0, 1, 2, 3]) {
        for (const [x, y] of [
          [4, 3],
          [2, 5],
        ]) {
          const offer = roomFor(village('cave', houseOf('cave', undefined, colour) ?? undefined), { x, y }, STARTER)
          expect([offer?.room.id, offer?.belongs]).toStrictEqual(['room-cave', true])
        }
      }
      expect(found('cave', 15, 15)).toStrictEqual(['room-house', false])
    })

    await it('is not what one looks for first in the doorway of a room', async () => {
      for (const { id, door } of ROOMS) {
        const offer = roomFor(village(id), { x: 2 + door.x, y: 2 + door.y }, STARTER)
        expect([offer?.room.id, offer?.belongs]).toStrictEqual([id, false])
      }
      // In a pulled one neither, in any size and colour.
      for (const { id } of STARTER_BUILDINGS.filter(({ inside }) => inside)) {
        for (const size of [undefined, { columns: 6, rows: 6 }, { columns: 9, rows: 8 }]) {
          for (const colour of [0, 1, 2, 3]) {
            const stamp = houseOf(id, size, colour)
            const { x = 0, y = 0 } = stamp?.doorway ?? {}
            const offer = roomFor(village(id, stamp ?? undefined), { x: 2 + x, y: 2 + y }, STARTER)
            expect([id, colour, offer?.belongs]).toStrictEqual([id, colour, false])
          }
        }
      }
    })

    await it('is none where the sheet has lost one of its tiles', async () => {
      const cut = { ...STARTER, sprites: STARTER.sprites.filter(({ col, row }) => col !== 15 || row !== 3) }
      expect(roomFor(village('house'), { x: 3, y: 5 }, cut)).toBe(null)
      expect(roomFor(village('cave'), { x: 4, y: 3 }, cut)?.room.id).toBe('room-cave')
    })

    await it('has a door like the first one that leads back out, known as its way back', async () => {
      const map = built(0)
      const [back] = map.objectPlacements ?? []
      expect(back.inline?.components.find(({ type }) => type === 'teleport')).toStrictEqual({
        type: 'teleport',
        targetMapId: 'village',
        targetTileX: 5,
        targetTileY: 9,
        facing: 'down',
      })
      const teleport = { targetMapId: 'inside', targetTileX: 4, targetTileY: 6 }
      const door = { mapId: 'village', tile: { x: 5, y: 8 }, definition: DOOR, teleport, libraryId: 'door' }
      expect(wayBackOf(door, live(map))?.placement.id).toBe(back.id)
    })
  })

  await describe('a room somebody has worked in', async () => {
    await it('is told from one that was only looked at', async () => {
      const made = built(0)
      const [layer] = made.layers
      const saved = {
        ...made,
        editorData: { atlasX: 400 },
        layers: [{ ...layer, sprites: [...(layer.sprites ?? [])].sort((a, b) => a.x - b.x) }],
      }
      expect(isSameRoom(made, saved)).toBe(true)
      expect(isSameRoom(made, { ...made, name: 'My room' })).toBe(false)
      expect(isSameRoom(made, { ...made, objectPlacements: [] })).toBe(false)
      expect(isSameRoom(made, { ...made, layers: [{ ...layer, sprites: layer.sprites?.slice(1) }] })).toBe(false)
    })
  })
}
