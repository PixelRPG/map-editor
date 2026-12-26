import type { MapData } from '../types/data/MapData.ts'
import { isMapMood, type MapMood } from '../types/data/MapMood.ts'
import type { TileCoord } from './actor-tile.ts'
import { ofPlace } from './zone-cells.ts'

/** How long one mood takes to become another, in milliseconds. */
export const MOOD_CHANGE_MS = 600

/** A see-through colour over the map: 0 to 255, `a` 0 to 1. */
export interface MoodColour {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

export const NO_MOOD: MoodColour = { r: 0, g: 0, b: 0, a: 0 }

/**
 * Chosen by eye on both sample games: a person, an item and a door are found at
 * a glance in each. A flat colour shrinks every difference between two colours
 * by `a`, so `a` is the limit: what one can use keeps 70 % of its contrast to
 * the ground.
 */
export const MOOD_COLOURS: Readonly<Record<MapMood, MoodColour>> = {
  clear: NO_MOOD,
  evening: { r: 255, g: 120, b: 40, a: 0.24 },
  night: { r: 0, g: 0, b: 200, a: 0.3 },
  cave: { r: 14, g: 10, b: 16, a: 0.34 },
  fog: { r: 216, g: 224, b: 232, a: 0.27 },
}

/**
 * The mood where the hero stands: the one of the zone there, else the map's,
 * the way the music is found. One this build does not know counts as none.
 */
export function moodAt(map: Pick<MapData, 'mood' | 'zones'>, tile: TileCoord | null): MapMood | null {
  return ofPlace(map, tile, ({ mood }) => (isMapMood(mood) ? mood : null))
}

/** `map` with the mood an action gave it, where one did that this build knows. */
export function withHeldMood<M extends Pick<MapData, 'mood'>>(map: M, held: unknown): M {
  return isMapMood(held) ? { ...map, mood: held } : map
}

/**
 * The colour `done` (0 to 1) of the way from one to another. Mixed as it is
 * seen, by how much of each there is, so a mood that fades out keeps its colour
 * and does not pass through black.
 */
export function mixMoods(from: MoodColour, to: MoodColour, done: number): MoodColour {
  if (done >= 1) return to
  const left = from.a * (1 - done)
  const come = to.a * done
  const a = left + come
  if (a <= 0) return NO_MOOD
  const mix = (was: number, is: number) => (was * left + is * come) / a
  return { r: mix(from.r, to.r), g: mix(from.g, to.g), b: mix(from.b, to.b), a }
}
