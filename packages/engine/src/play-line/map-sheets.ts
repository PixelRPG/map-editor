import type { MapResource } from '../resource/MapResource.ts'
import { applyMapSpriteSetsSet } from '../sync/project-operations.ts'
import type { MapData } from '../types/data/MapData.ts'
import type { SpriteSetReference } from '../types/reference/SpriteSetReference.ts'
import { rawOf } from './read.ts'

/**
 * `EditWord.kind` of the sheets a map draws from. It goes ahead of the strokes: a stroke says
 * its tile by the number the sheet has on this map.
 */
export const MAP_SHEETS = 'map.sheets'

/** All sheets of the map as they are now. */
export interface MapSheets {
  readonly spriteSets: readonly SpriteSetReference[]
}

export const sheetsOf = ({ spriteSets }: MapData): MapSheets => ({ spriteSets: spriteSets ?? [] })

/** Give `map` what the leader says. An entry that cannot be used is left out. */
export function takeMapSheets(map: MapResource, payload: unknown): void {
  const spriteSets = rawOf(payload)?.spriteSets
  if (!Array.isArray(spriteSets)) return
  applyMapSpriteSetsSet([map.mapData], { mapId: map.mapData.id, spriteSets })
  map.followSheets()
}
