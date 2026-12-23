import type { MapData, MapMusic } from '../types/data/MapData.ts'
import type { TileCoord } from './actor-tile.ts'
import { zoneAt } from './zone-cells.ts'

/** What to do with the music when the map on screen changes. */
export type MusicStep = 'keep' | 'start' | 'stop' | 'crossfade'

/** How long the old and new track overlap, in milliseconds. */
export const MUSIC_CROSSFADE_MS = 600

/**
 * Decide the music step between two maps. Pure: the same sound id on both
 * sides is `keep`, so a door into a room with the same theme does not restart
 * it; no music on either side is `keep` too (nothing to change). A volume
 * that differs under the same sound id is also a `keep` — the sound is what
 * the player hears as "the same music".
 */
export function planMusic(current: MapMusic | null | undefined, next: MapMusic | null | undefined): MusicStep {
  if (!current && !next) return 'keep'
  if (!current && next) return 'start'
  if (current && !next) return 'stop'
  return current?.soundId === next?.soundId ? 'keep' : 'crossfade'
}

/**
 * What plays while the hero stands on `tile`: the music of the zone there,
 * else the map's. One that names a sound the game does not have counts as
 * none, so a deleted sound leaves the map's music, or silence, and never the
 * music of the place the hero came from.
 */
export function musicAt(
  map: Pick<MapData, 'music' | 'zones'>,
  tile: TileCoord | null,
  hasSound: (soundId: string) => boolean,
): MapMusic | null {
  const ofZone = tile && zoneAt(map, tile.tileX, tile.tileY)?.music
  return [ofZone, map.music].find((music) => music && hasSound(music.soundId)) ?? null
}
