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

import type { MapData, SpriteSetData } from '../types/data/index.ts'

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

export default async () => {
  await describe('layers of the shipped maps', async () => {
    const maps = shippedMaps()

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

    await it('have a floor under every tile that stands on it, so erasing one leaves no hole', async () => {
      const holes: string[] = []
      let count = 0
      for (const { file, map } of maps.filter(({ file }) => /\/(harvest|blank-starter)\//.test(file))) {
        const [floor, ...upper] = map.layers
        const floored = new Set((floor.sprites ?? []).map(({ x, y }) => `${x},${y}`))
        for (const { x, y } of upper.flatMap(({ sprites = [] }) => sprites)) {
          count++
          if (!floored.has(`${x},${y}`)) holes.push(`${file} ${x},${y}`)
        }
      }
      expect(count).toBeGreaterThan(2000)
      expect(holes).toStrictEqual([])
    })
  })
}
