import type { MapData } from '../types/data/index.ts'

/**
 * A number for each thing placed on a map, the same on every device: its place
 * among their ids in order. It stands for the id twenty times a second.
 * Whatever else is there has one from {@link size} up, which the leader gives.
 */
export class BodyKeys {
  private readonly ids: readonly string[]
  private readonly keys: ReadonlyMap<string, number>

  constructor(map: Pick<MapData, 'objectPlacements'>) {
    this.ids = [...new Set((map.objectPlacements ?? []).map(({ id }) => id))].sort()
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
}
