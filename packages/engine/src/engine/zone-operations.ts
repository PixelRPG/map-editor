import { type Command, EditZoneCommand } from '../commands/index.ts'
import type { MapData, MapMusic, ZoneData } from '../types/data/index.ts'
import { finishStroke } from '../services/open-stroke.ts'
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

  /**
   * Rename a zone or give it other music, as one undo step. A key that is not
   * in `change` stays; `music: null` takes the music away. `false` when there
   * is nothing to change.
   */
  edit(zoneId: string, change: { name?: string; music?: MapMusic | null }): boolean {
    const zone = this.zone(zoneId)
    if (!zone) return false
    const name = change.name?.trim() || zone.name
    const music = change.music === undefined ? zone.music : (change.music ?? undefined)
    if (name === zone.name && JSON.stringify(music) === JSON.stringify(zone.music)) return false
    this.execute(new EditZoneCommand({ zoneId, before: info(zone), after: info({ name, music }) }))
    return true
  }

  /** Take a zone off the map, as one undo step that brings back its tiles and music. */
  remove(zoneId: string): boolean {
    // Its cells are copied below, and a stroke may be adding to them.
    const scene = this.activeScene()
    if (scene) finishStroke(scene)
    const zone = this.zone(zoneId)
    if (!zone) return false
    const index = this.map?.zones?.indexOf(zone) ?? 0
    const removed = { index, cells: structuredClone(zone.cells) }
    this.execute(new EditZoneCommand({ zoneId, before: info(zone), after: null, removed }))
    return true
  }

  private zone(zoneId: string): ZoneData | undefined {
    return this.map?.zones?.find((zone) => zone.id === zoneId)
  }

  private get map(): MapData | null {
    return this.activeScene()?.mapResource?.mapData ?? null
  }
}

/** A zone's name and music, without a `music` key where it has none. */
function info({ name, music }: { name: string; music?: MapMusic }): { name: string; music?: MapMusic } {
  return music ? { name, music: { ...music } } : { name }
}
