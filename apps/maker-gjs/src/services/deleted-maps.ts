import type { MapData, MapReference } from '@pixelrpg/engine'

/** How long a deleted map can be brought back. */
export const KEPT_DAYS = 30

export const DAY_MS = 24 * 60 * 60 * 1000

/** A deleted map with all that is needed to bring it back. */
export interface DeletedMap {
  readonly reference: MapReference
  readonly mapData: MapData
  /** The maps that came after it in the list. */
  readonly followedBy: readonly string[]
  /** Whether something on another map led to it. */
  readonly wasLedTo: boolean
  readonly deletedAt: number
}

/** Where they are when the app is closed. */
export interface DeletedMapsDisk {
  /** Those of the game at `projectPath`; what is older than {@link KEPT_DAYS} is dropped, of every game. */
  read(projectPath: string, now: number): DeletedMap[]
  write(projectPath: string, map: DeletedMap): void
  remove(projectPath: string, mapId: string): void
}

/**
 * The maps that were deleted from the open game, for {@link KEPT_DAYS} days.
 *
 * They are with the app and not in the folder of the game: whoever gives a game
 * away gives what is in it, and not what they took out. The price is that a
 * folder that was moved or renamed is another game here.
 */
export class DeletedMaps {
  private readonly maps = new Map<string, DeletedMap>()
  private projectPath: string | null = null

  /** Without `disk` they last as long as the game is open. */
  constructor(
    private readonly disk: DeletedMapsDisk | null = null,
    private readonly now: () => number = Date.now,
  ) {}

  open(projectPath: string | null): void {
    this.projectPath = projectPath
    this.maps.clear()
    if (!projectPath) return
    for (const map of this.disk?.read(projectPath, this.now()) ?? []) this.maps.set(map.reference.id, map)
  }

  keep(map: Omit<DeletedMap, 'deletedAt'>): void {
    // A copy: whoever still holds the old one may write in it.
    const kept: DeletedMap = { ...(JSON.parse(JSON.stringify(map)) as typeof map), deletedAt: this.now() }
    this.maps.set(map.reference.id, kept)
    if (this.projectPath) this.disk?.write(this.projectPath, kept)
  }

  /** It is back. */
  drop(mapId: string): void {
    if (this.maps.delete(mapId) && this.projectPath) this.disk?.remove(this.projectPath, mapId)
  }

  find(mapId: string): DeletedMap | null {
    return this.maps.get(mapId) ?? null
  }

  /** The one that was deleted last comes first. */
  list(): DeletedMap[] {
    const oldest = this.now() - KEPT_DAYS * DAY_MS
    return [...this.maps.values()]
      .filter(({ deletedAt }) => deletedAt >= oldest)
      .sort((one, other) => other.deletedAt - one.deletedAt)
  }
}
