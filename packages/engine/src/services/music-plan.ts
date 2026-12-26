import type { MapData, MapMusic } from '../types/data/MapData.ts'
import type { TileCoord } from './actor-tile.ts'
import { ofPlace } from './zone-cells.ts'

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
  return ofPlace(map, tile, ({ music }) => (music && hasSound(music.soundId) ? music : null))
}

/**
 * `map` with the music an action gave it, where one did: `null` = none is to
 * play. A sound the game no longer has leaves the map its own.
 */
export function withHeldMusic<M extends Pick<MapData, 'music'>>(
  map: M,
  held: MapMusic | null | undefined,
  hasSound: (soundId: string) => boolean,
): M {
  if (held === undefined || (held && !hasSound(held.soundId))) return map
  return { ...map, music: held ?? undefined }
}
