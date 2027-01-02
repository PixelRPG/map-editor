import type { MapData, MapMusic } from './MapData.ts'
import type { MapMood } from './MapMood.ts'

/** What one hears and how light it is on a map, both as they are now; `null` = nothing of its own. */
export interface MapAir {
  readonly music: MapMusic | null
  readonly mood: MapMood | null
}

export const airOf = ({ music, mood }: MapData): MapAir => ({ music: music ?? null, mood: mood ?? null })
