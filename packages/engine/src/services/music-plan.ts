import type { MapMusic } from '../types/data/MapData.ts'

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
