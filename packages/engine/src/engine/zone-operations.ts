import { type Command, EditZoneCommand } from '../commands/index.ts'
import type { MapData, MapMood, MapMusic, ZoneData, ZoneInfo } from '../types/data/index.ts'
import { finishStroke } from '../services/open-stroke.ts'
import { unusedId } from '../types/data/stable-id.ts'
import type { ActiveSceneAccessor } from './scene-binding.ts'

/**
 * The zone list of the active map. Painting one is `ZoneEditing`'s. Each answers that nothing was
 * done also where the edit has to wait for the end of a run.
 */
export class ZoneOperations {
  constructor(
    private readonly activeScene: ActiveSceneAccessor,
    private readonly execute: (command: Command, origin?: string) => boolean,
  ) {}

  /** Make an empty zone, as one undo step. Returns its id, or `null` without a map or a name. */
  add(name: string): string | null {
    const map = this.map
    const trimmed = name.trim()
    if (!map || !trimmed) return null
    // Random, not from the name: two peers may both make a "Forest" at once,
    // and a second zone under a taken id is dropped.
    const zoneId = unusedId(map.zones ?? [], `zone-${Math.random().toString(36).slice(2, 10)}`)
    return this.execute(new EditZoneCommand({ zoneId, before: null, after: { name: trimmed } })) ? zoneId : null
  }

  /**
   * Rename a zone or give it other music or another mood, as one undo step. A
   * key that is not in `change` stays; `null` takes the music or mood away.
   * `false` when there is nothing to change.
   */
  edit(zoneId: string, change: { name?: string; music?: MapMusic | null; mood?: MapMood | null }): boolean {
    const zone = this.zone(zoneId)
    if (!zone) return false
    const name = change.name?.trim() || zone.name
    const music = change.music === undefined ? zone.music : (change.music ?? undefined)
    const mood = change.mood === undefined ? zone.mood : (change.mood ?? undefined)
    const before = info(zone)
    const after = info({ name, music, mood })
    if (JSON.stringify(before) === JSON.stringify(after)) return false
    return this.execute(new EditZoneCommand({ zoneId, before, after }))
  }

  /** Take a zone off the map, as one undo step that brings back its tiles, music and mood. */
  remove(zoneId: string): boolean {
    // Its cells are copied below, and a stroke may be adding to them.
    const scene = this.activeScene()
    if (scene) finishStroke(scene)
    const zone = this.zone(zoneId)
    if (!zone) return false
    const index = this.map?.zones?.indexOf(zone) ?? 0
    const removed = { index, cells: structuredClone(zone.cells) }
    return this.execute(new EditZoneCommand({ zoneId, before: allButCells(zone), after: null, removed }))
  }

  private zone(zoneId: string): ZoneData | undefined {
    return this.map?.zones?.find((zone) => zone.id === zoneId)
  }

  private get map(): MapData | null {
    return this.activeScene()?.mapResource?.mapData ?? null
  }
}

/** All that would be gone with a zone beside its cells, also what a newer app wrote. */
function allButCells({ id: _id, cells: _cells, ...others }: ZoneData): ZoneInfo {
  return structuredClone(others)
}

/** What a zone says about itself, without a key for what it does not say. */
function info({ name, music, mood }: ZoneInfo): ZoneInfo {
  return { name, ...(music && { music: { ...music } }), ...(mood && { mood }) }
}
