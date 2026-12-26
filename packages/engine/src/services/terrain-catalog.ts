import type { MapResource } from '../resource/MapResource.ts'
import { type TerrainAddress, terrainIndexOf } from '../resource/terrain.ts'
import type { SpriteSetData, TerrainData } from '../types/data/index.ts'

/**
 * Terrain lookup for the sprite sets a map uses.
 *
 * Built once per edit rather than per neighbour: the alternative is a
 * linear scan of every terrain's table for every one of the (at most
 * 16) touched cells times eight neighbours.
 */
export interface TerrainCatalog {
  /** The terrain a sprite in a cell belongs to, or `undefined`. */
  terrainOfSprite(spriteSetId: string, spriteId: number): TerrainData | undefined
  /** The terrain a brush addresses, or `undefined`. */
  terrainAt(address: TerrainAddress): TerrainData | undefined
  /** Whether any sprite set in the catalogue defines a terrain at all. */
  readonly hasTerrains: boolean
}

/** Build a catalogue from `(spriteSetId → data)` pairs. Pure — the unit tests use it directly. */
export function terrainCatalogOf(sets: Iterable<readonly [string, Pick<SpriteSetData, 'terrains'>]>): TerrainCatalog {
  const bySet = new Map<string, Map<number, TerrainData>>()
  const byId = new Map<string, Map<string, TerrainData>>()
  let hasTerrains = false
  for (const [spriteSetId, data] of sets) {
    bySet.set(spriteSetId, terrainIndexOf(data))
    const ids = new Map<string, TerrainData>()
    for (const terrain of data.terrains ?? []) {
      if (!ids.has(terrain.id)) ids.set(terrain.id, terrain)
      hasTerrains = true
    }
    byId.set(spriteSetId, ids)
  }
  return {
    hasTerrains,
    terrainOfSprite: (spriteSetId, spriteId) => bySet.get(spriteSetId)?.get(spriteId),
    terrainAt: ({ spriteSetId, terrainId }) => byId.get(spriteSetId)?.get(terrainId),
  }
}

/** The catalogue for every sprite set a loaded map holds. */
export function terrainCatalogForMap(mapResource: MapResource | null | undefined): TerrainCatalog {
  if (!mapResource) return terrainCatalogOf([])
  const entries: Array<readonly [string, Pick<SpriteSetData, 'terrains'>]> = []
  for (const [spriteSetId, resource] of mapResource.getAllSpriteSetResources()) {
    if (resource.data) entries.push([spriteSetId, resource.data])
  }
  return terrainCatalogOf(entries)
}
