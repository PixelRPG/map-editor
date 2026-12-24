/**
 * What the light of a place can be. `clear` is full light: what an area says
 * that is free of the mood of its map.
 */
export const MAP_MOODS = ['clear', 'evening', 'night', 'cave', 'fog'] as const

export type MapMood = (typeof MAP_MOODS)[number]

/** Whether this build knows `value` as a mood. */
export function isMapMood(value: unknown): value is MapMood {
  return (MAP_MOODS as readonly unknown[]).includes(value)
}

/**
 * What a load reports about a stored `mood`, or `null`. Never a reason to
 * refuse the map: it may be a mood of a newer build, so it counts as absent
 * and stays in the file.
 */
export function mapMoodWarning(value: unknown): string | null {
  if (value === undefined || isMapMood(value)) return null
  return `mood ${JSON.stringify(value)} is not one this build has (${MAP_MOODS.join(', ')}), so it is passed over`
}
