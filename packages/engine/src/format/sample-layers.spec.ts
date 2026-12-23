/**
 * How the SHIPPED maps are painted on their layers.
 *
 * A layer cell holds one tile: the eraser empties the whole cell of the
 * active layer, so a shore painted into the same cell as its water takes
 * the water with it. The one stack a brush writes itself is a floor under
 * a tile of an `overlay` terrain (`TerrainData.overlay`).
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import { type Entity, type Scene, TileMap } from 'excalibur'

import { MapEditorComponent, type TileSpriteRef } from '../components/map-editor.component.ts'
import { TileMapPlaneComponent } from '../components/tilemap-plane.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { setInitialSprites } from '../services/map-editor-shadow.service.ts'
import { tilePropertiesAt } from '../services/tile-surface.ts'
import { DEFAULT_LAYER_PLANE, type LayerPlane, type MapData, type SpriteSetData } from '../types/data/index.ts'

/** The suites run in the folder of their package. */
const GAMES = '../../games'

interface ShippedMap {
  file: string
  map: MapData
  spriteSets: Map<string, SpriteSetData>
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T

function loadMap(file: string): ShippedMap {
  const map = readJson<MapData>(file)
  const folder = file.slice(0, file.lastIndexOf('/'))
  const spriteSets = new Map(
    (map.spriteSets ?? []).map((ref) => [ref.id, readJson<SpriteSetData>(`${folder}/${ref.path}`)]),
  )
  return { file, map, spriteSets }
}

function shippedMaps(): ShippedMap[] {
  return readdirSync(GAMES)
    .map((game) => `${GAMES}/${game}/maps`)
    .filter((folder) => existsSync(folder))
    .flatMap((folder) => readdirSync(folder).map((file) => `${folder}/${file}`))
    .filter((file) => file.endsWith('.json'))
    .map(loadMap)
}

function isOverlayTerrainSprite(spriteSet: SpriteSetData | undefined, spriteId: number): boolean {
  return (spriteSet?.terrains ?? []).some(
    (terrain) =>
      terrain.overlay === true &&
      (Object.values(terrain.tiles).includes(spriteId) || terrain.members?.includes(spriteId) === true),
  )
}

/** A scene holding the live tile shadow, so `tilePropertiesAt` answers as it does in a run. */
function liveScene({ map, spriteSets }: ShippedMap): { scene: Scene; mapResource: MapResource } {
  const planes = new Map<LayerPlane, Map<string, TileSpriteRef[]>>()
  for (const layer of map.layers) {
    const plane = layer.plane ?? DEFAULT_LAYER_PLANE
    const cells = planes.get(plane) ?? new Map<string, TileSpriteRef[]>()
    planes.set(plane, cells)
    for (const sprite of layer.sprites ?? []) {
      const key = `${sprite.x},${sprite.y}`
      cells.set(key, [...(cells.get(key) ?? []), { ...sprite, layerId: layer.id }])
    }
  }
  const entities: Entity[] = [...planes].map(([plane, cells]) => {
    const tileMap = new TileMap({ tileWidth: 16, tileHeight: 16, columns: map.columns, rows: map.rows })
    tileMap.addComponent(new TileMapPlaneComponent(plane))
    const editor = new MapEditorComponent()
    setInitialSprites(editor, cells)
    tileMap.addComponent(editor)
    return tileMap
  })
  const mapResource = {
    mapData: map,
    getSpriteSetResource: (id: string) => ({ data: spriteSets.get(id) }),
  } as unknown as MapResource
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, { mapResource, world: { entityManager: { entities } } })
  return { scene, mapResource }
}

const cellsOf = (map: MapData, layerId: string): Set<string> =>
  new Set((map.layers.find((layer) => layer.id === layerId)?.sprites ?? []).map((s) => `${s.x},${s.y}`))

export default async () => {
  await describe('layers of the shipped maps', async () => {
    const maps = shippedMaps()
    const forest = maps.find((m) => m.map.id === 'kokiri-forest') as ShippedMap

    await it('hold one tile per cell, apart from an overlay terrain on its floor', async () => {
      expect(maps.length).toBeGreaterThan(1)
      const stacked: string[] = []
      for (const { file, map, spriteSets } of maps) {
        for (const layer of map.layers) {
          const taken = new Set<string>()
          for (const sprite of layer.sprites ?? []) {
            const key = `${sprite.x},${sprite.y}`
            if (taken.has(key) && !isOverlayTerrainSprite(spriteSets.get(sprite.spriteSetId), sprite.spriteId)) {
              stacked.push(`${file} ${layer.id} ${key}`)
            }
            taken.add(key)
          }
        }
      }
      expect(stacked.length).toBe(0)
    })

    await it('keep the walls of the double house under the hero', async () => {
      const overlay = cellsOf(forest.map, 'layer_overlay')
      const shore = cellsOf(forest.map, 'layer_shore')
      for (const key of ['88,62', '89,62', '92,62', '93,62']) {
        expect(overlay.has(key)).toBe(false)
        expect(shore.has(key)).toBe(true)
      }
      // The arch between them is walked through, so it stays above.
      expect(overlay.has('90,62')).toBe(true)
      expect(overlay.has('91,62')).toBe(true)
    })

    await it('keep every water cell water, the shores included', async () => {
      const { scene, mapResource } = liveScene(forest)
      const surfaceAt = (x: number, y: number) => tilePropertiesAt(mapResource, scene, x, y).surface
      let water = 0
      for (let y = 0; y < forest.map.rows; y++) {
        for (let x = 0; x < forest.map.columns; x++) {
          if (surfaceAt(x, y) === 'water') water++
        }
      }
      // 367 answered water while shore and water shared a layer. The one more
      // is (93,31): its cliff face names no surface, and the lookup now goes on
      // to the water the same cell has always held below it.
      expect(water).toBe(368)
      expect(surfaceAt(93, 31)).toBe('water')
    })

    await it('keep a floor under every shore tile, so erasing one leaves no hole', async () => {
      const floor = cellsOf(forest.map, 'layer_ground')
      const shore = cellsOf(forest.map, 'layer_shore')
      expect(shore.size).toBe(279)
      expect([...shore].filter((key) => !floor.has(key)).join(' ')).toBe('')
    })
  })
}
