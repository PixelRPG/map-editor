/** The tiles of a map that got another size are the ones it would have if it were opened like that. */

import { describe, expect, it } from '@gjsify/unit'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import { dice } from '../dice.test-data.ts'
import { type MapBounds, mapBottom, mapLeft, mapRight, mapTop } from '../services/map-bounds.ts'
import { setBounds, settleOn } from '../services/map-edges.ts'
import { setSpritesAt } from '../services/map-editor-shadow.service.ts'
import { depthMap } from '../services/tile-cover.ts'
import { rebuildAllTileGraphics } from '../services/tile-graphics.manager.ts'
import { tileHistoryOf } from '../services/tile-history.ts'
import type { LayerPlane, MapData, SpriteDataMap, SpriteSetData } from '../types/data/index.ts'
import { LAYER_PLANES } from '../types/data/LayerData.ts'
import { MapResource } from './MapResource.ts'
import { PlaneTileMap } from './plane-tile-map.ts'
import type { SpriteSetResource } from './SpriteSetResource.ts'

const SHEET = {
  id: 's',
  sprites: [
    { id: 0, solid: false },
    { id: 1, solid: true, tileProperties: { surface: 'water', swimmable: true } },
    { id: 2, solid: false, tileProperties: { surface: 'wood', carries: true } },
    { id: 3, solid: true },
    { id: 4, solid: true, colliders: [{ type: 'rectangle', width: 9, height: 5, offset: { x: 2, y: 3 } }] },
  ],
} as unknown as SpriteSetData

const LAYERS: readonly (readonly [id: string, plane: LayerPlane, visible: boolean])[] = [
  ['ground', 'ground', true],
  ['hidden', 'ground', false],
  ['bridge', 'hero', true],
  ['things', 'hero', true],
  ['roof', 'overlay', true],
]

type Roll = (sides: number) => number

function rollOf(seed: number): Roll {
  const next = dice(seed)
  return (sides) => Math.floor(next() * sides)
}

function open(data: MapData): MapResource {
  const map = MapResource.ofData(data)
  const pictureOf = (id: number) => ({ id, width: 16, height: 16, clone: () => pictureOf(id) })
  const pictures = Object.fromEntries(SHEET.sprites.map(({ id }) => [id, pictureOf(id)]))
  const sheet = { data: SHEET, sprites: pictures, animations: {} } as unknown as SpriteSetResource
  ;(map as unknown as { spriteSetResources: Map<string, SpriteSetResource> }).spriteSetResources = new Map([
    ['s', sheet],
  ])
  return map
}

const spritesOn = (cells: readonly SpriteDataMap[], roll: Roll) =>
  cells.flatMap(({ x, y }) =>
    roll(3) === 0 ? [] : [{ x, y, spriteSetId: 's', spriteId: roll(5), ...(roll(9) === 0 && { solid: true }) }],
  )

function cellsOf(bounds: MapBounds): SpriteDataMap[] {
  const cells: SpriteDataMap[] = []
  for (let y = mapTop(bounds); y < mapBottom(bounds); y++) {
    for (let x = mapLeft(bounds); x < mapRight(bounds); x++) cells.push({ x, y } as SpriteDataMap)
  }
  return cells
}

function someMap(roll: Roll): MapData {
  const size = { columns: 20, rows: 18, origin: { x: -3, y: 0 } }
  return {
    ...{ id: 'm', name: 'm', version: '1.0.0', tileWidth: 16, tileHeight: 16, spriteSets: [], ...size },
    layers: LAYERS.map(([id, plane, visible]) => ({
      ...{ id, name: id, plane, visible },
      sprites: spritesOn(cellsOf(size), roll),
    })),
  } as unknown as MapData
}

/** All that somebody can see or run into. */
function shown(map: MapResource) {
  const cover = [...(depthMap(map).cover?.cells ?? [])].sort((a, b) => a - b)
  const planes = LAYER_PLANES.map((plane) => {
    const tileMap = map.getTileMapForPlane(plane) as PlaneTileMap
    tileMap.setCollisionActive(true)
    tileMap.regions.active.fill(1)
    tileMap.applyRegions()
    const walls = tileMap.collider.get()
    const boxes = (walls as unknown as { getColliders(): { bounds: object }[] } | undefined)?.getColliders() ?? []
    const { columns, rows, origin } = tileMap
    return {
      size: [columns, rows, origin.x, origin.y],
      tiles: cellsOf(tileMap).map(({ x, y }) => {
        const tile = tileMap.getTile(x, y)
        const pictures = tile?.getGraphics().map((picture) => (picture as unknown as { id: number }).id)
        return [tile?.x, tile?.y, tile?.isSolid, pictures, tile?.getColliders().length, tile && map.needsSwimming(tile)]
      }),
      boxes: boxes.map(({ bounds }) => JSON.stringify(bounds)).sort(),
      painted: Object.entries(tileMap.get(MapEditorComponent).sprites)
        .map(([cell, refs]) => [cell, refs.toSorted((a, b) => (a.layerId < b.layerId ? -1 : 1))] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    }
  })
  return { cover, planes }
}

/** Somebody paints, and then the map has these edges, with something on the new cells. */
function change(map: MapResource, to: MapBounds, roll: Roll): void {
  const ground = map.getTileMapForPlane('ground') as PlaneTileMap
  const [x, y] = [ground.origin.x + roll(ground.columns), ground.origin.y + roll(ground.rows)]
  setSpritesAt(ground.get(MapEditorComponent), x, y, 'ground', [{ spriteSetId: 's', spriteId: 3 }])
  const tile = ground.getTile(x, y)
  if (tile) {
    map.refreshTileSolidFromEditor(ground, tile)
    rebuildAllTileGraphics(ground, map, tile)
  }
  map.moveEdges((data) => {
    const before = { columns: data.columns, rows: data.rows, origin: data.origin }
    setBounds(data, to)
    const brought = new Map([['ground', new Map(cellsOf(to).map((at) => [`${at.x},${at.y}`, spritesOn([at], roll)]))]])
    settleOn(data, before, brought, tileHistoryOf(data))
  })
}

export default async () => {
  await describe('a map whose edges moved', async () => {
    for (const swims of [false, true]) {
      await it(`has the tiles and walls of one that was opened like that${swims ? ', also for who can swim' : ''}`, async () => {
        for (let seed = 1; seed <= 12; seed++) {
          const roll = rollOf(seed)
          const map = open(someMap(roll))
          map.ensureTileMaps()
          map.setSwimming(swims)
          for (let step = 0; step < 4; step++) {
            const size = { columns: 4 + roll(36), rows: 4 + roll(36), origin: { x: roll(20) - 12, y: roll(20) - 12 } }
            change(map, size, roll)
            map.syncShadowToMapData()
            const fresh = open(structuredClone(map.mapData))
            fresh.ensureTileMaps()
            fresh.setSwimming(swims)
            expect(JSON.stringify(shown(map))).toBe(JSON.stringify(shown(fresh)))
          }
        }
      })
    }
  })
}
