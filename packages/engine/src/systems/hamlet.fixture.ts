/** A map with a house on it that is moved by hand, and what the specs ask of it. */

import { buildingStamp } from '../resource/building.ts'
import { HOUSE } from '../resource/building.test-data.ts'
import type { MapData, ObjectPlacement, SpriteSetData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { type Hand, openMap } from './map-by-hand.fixture.ts'

export const GRASS = 5
/** Solid, and by itself. */
export const BENCH = 6

export type Rig = Awaited<ReturnType<typeof openHamlet>>

export const thing = (id: string, tileX: number, tileY: number, components: object[] = []): ObjectPlacement => ({
  ...{ id, layerId: 'walls', tileX, tileY },
  inline: { id, name: id, components } as ObjectPlacement['inline'],
})

/** 14 by 10 tiles of grass with a house of 3x4 at 1,1, its door at 2,4, and a bench at 8,4. */
export async function openHamlet(change: (map: MapData, sheet: SpriteSetData) => void = () => {}) {
  const t = await openMap('select', (map, sheet) => {
    Object.assign(map, { columns: 14, rows: 10, objectPlacements: [thing('door', 2, 4)] })
    map.layers.push({ id: 'roofs', name: 'Roofs', visible: true, plane: 'overlay', sprites: [] })
    const tile = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'tiles', spriteId })
    const [grass, walls, roofs] = map.layers
    grass.sprites = Array.from({ length: 140 }, (_, i) => tile(i % 14, Math.floor(i / 14), GRASS))
    walls.sprites = [tile(8, 4, BENCH)]
    roofs.sprites = []
    for (const { plane, cells } of buildingStamp({ plan: HOUSE, spriteSetId: 'tiles' }).piece.layers) {
      const layer = plane === 'overlay' ? roofs : grass
      cells.forEach((stack, i) => {
        for (const { spriteId } of stack) layer.sprites?.push(tile(1 + (i % 3), 1 + Math.floor(i / 3), spriteId))
      })
    }
    sheet.sprites = Array.from({ length: 80 }, (_, id) => ({
      ...{ id, col: id % 10, row: Math.floor(id / 10) },
      ...(id === BENCH ? { solid: true } : {}),
    }))
    change(map, sheet)
  })
  const said: string[] = []
  t.events.on(EngineEvent.SHEET_BUILDINGS_WANTED, ({ use }) => use([{ name: 'House', plan: HOUSE, parts: [] }]))
  t.events.on(EngineEvent.HOUSE_MARKED, ({ isMarked }) => void said.push(isMarked ? 'marked' : 'not marked'))
  t.events.on(EngineEvent.HOUSE_ROOM_WANTED, ({ gone }) => {
    if (gone.length > 0) said.push(`room: ${gone.map((one) => one.spriteId)}`)
  })
  t.events.on(EngineEvent.HOUSE_STAYS, () => void said.push('stays'))
  t.events.on(EngineEvent.EDIT_WAITS, () => void said.push('waits'))
  const ways: string[] = []
  t.events.on(EngineEvent.HOUSE_MOVED, ({ way: { from, to, things } }) => {
    ways.push(`${from.area.x},${from.area.y} to ${to.x},${to.y} with ${things.map(({ id }) => id)}`)
  })
  return { ...t, said, ways }
}

export const tap = (t: Rig, x: number, y: number, hand: Hand = 'mouse') => {
  t.press(hand, x, y)
  t.lift(hand, x, y)
}

/** The top left tile of the house, from its ridge and its foot; they are in two layers. */
export function house(t: Rig): string {
  const of = (layer: string, sprite: number) => t.tiles(layer).flatMap((one) => one.split(`:${sprite}`).slice(0, -1))
  return `${of('roofs', 10)} foot ${of('grass', 50)}`
}
export const HOME = '1,1 foot 1,4'
export const frame = (t: Rig) => {
  const { graphics, pos } = t.framed()
  return graphics.isVisible ? `${pos.x / 16},${pos.y / 16}` : 'none'
}
