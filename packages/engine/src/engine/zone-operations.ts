import { type Command, EditZoneCommand } from '../commands/index.ts'
import type { MapData } from '../types/data/index.ts'
import { unusedId } from '../types/data/stable-id.ts'
import type { ActiveSceneAccessor } from './scene-binding.ts'

/** The zone list of the active map. Painting one is `ZoneEditing`'s. */
export class ZoneOperations {
  constructor(
    private readonly activeScene: ActiveSceneAccessor,
    private readonly execute: (command: Command, origin?: string) => void,
  ) {}

  /** Make an empty zone, as one undo step. Returns its id, or `null` without a map or a name. */
  add(name: string): string | null {
    const map = this.map
    const trimmed = name.trim()
    if (!map || !trimmed) return null
    // Random, not from the name: two peers may both make a "Forest" at once,
    // and a second zone under a taken id is dropped.
    const zoneId = unusedId(map.zones ?? [], `zone-${Math.random().toString(36).slice(2, 10)}`)
    this.execute(new EditZoneCommand({ zoneId, before: null, after: { name: trimmed } }))
    return zoneId
  }

  private get map(): MapData | null {
    return this.activeScene()?.mapResource?.mapData ?? null
  }
}
