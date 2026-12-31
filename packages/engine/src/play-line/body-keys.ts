import type { MapData } from '../types/data/index.ts'

/**
 * How the things of a map differ from those its {@link BodyKeys} were made of: somebody
 * built while the run went on. Whoever comes in later has the map as it is now, and
 * gets to the same numbers with this.
 */
export interface ThingsSince {
  /** On the map now, and not when the numbers were given. */
  readonly placed: readonly string[]
  /** Not on the map any more, and still with a number. */
  readonly removed: readonly string[]
}

/**
 * A number for each thing placed on a map, the same on every device: its place
 * among their ids in order. It stands for the id twenty times a second.
 * Whatever else is there has one from {@link size} up, which the leader gives.
 *
 * The numbers are given once, as the scene begins, and stay: a thing that is placed
 * later is one of "whatever else", and one that is removed keeps its number and is
 * away. Giving them anew would make a word that is under way mean another body.
 */
export class BodyKeys {
  private readonly ids: readonly string[]
  private readonly keys: ReadonlyMap<string, number>

  constructor(map: Pick<MapData, 'objectPlacements'>, since?: ThingsSince | null) {
    const late = new Set(since?.placed)
    const then = idsOn(map).filter((id) => !late.has(id))
    this.ids = [...new Set([...then, ...(since?.removed ?? [])])].sort()
    this.keys = new Map(this.ids.map((id, key) => [id, key]))
  }

  get size(): number {
    return this.ids.length
  }

  keyOf(placementId: string): number | undefined {
    return this.keys.get(placementId)
  }

  idOf(key: number): string | undefined {
    return this.ids[key]
  }

  /** What was built on `map` since the numbers were given; `null` = nothing. */
  since(map: Pick<MapData, 'objectPlacements'>): ThingsSince | null {
    const now = new Set(idsOn(map))
    const placed = [...now].filter((id) => !this.keys.has(id))
    const removed = this.ids.filter((id) => !now.has(id))
    return placed.length + removed.length > 0 ? { placed, removed } : null
  }
}

const idsOn = (map: Pick<MapData, 'objectPlacements'>): string[] => (map.objectPlacements ?? []).map(({ id }) => id)
