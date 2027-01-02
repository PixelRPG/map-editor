import { applyMapMoodSet, applyMapMusicSet } from '../sync/project-operations.ts'
import type { MapData, MapMusic } from '../types/data/MapData.ts'
import type { MapMood } from '../types/data/MapMood.ts'
import { rawOf } from './read.ts'

/** `EditWord.kind` of the music and the mood of a map. */
export const MAP_AIR = 'map.air'

/** What one hears and how light it is on a map, both as they are now; `null` = nothing of its own. */
export interface MapAir {
  readonly music: MapMusic | null
  readonly mood: MapMood | null
}

export const airOf = ({ music, mood }: MapData): MapAir => ({ music: music ?? null, mood: mood ?? null })

/** Give `map` what the leader says. A part that cannot be used stays as it is here. */
export function takeAir(map: MapData, payload: unknown): void {
  const said = rawOf(payload)
  const mapId = map.id
  if (said?.music !== undefined) applyMapMusicSet([map], { mapId, music: said.music as MapMusic | null })
  if (said?.mood !== undefined) applyMapMoodSet([map], { mapId, mood: said.mood as MapMood | null })
}
