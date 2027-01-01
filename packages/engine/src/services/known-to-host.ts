import type { EventEmitter } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { type NamedBuilding, namedBuildingsOf } from '../resource/sheet-building.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'

/** What only the host knows of the game around a map. Without one it is what the map says itself. */

type Events = EventEmitter<EngineEventMap>

/** The buildings a sheet of `map` has. */
export const buildingsKnown =
  (map: MapResource, events: Events) =>
  (spriteSetId: string): readonly NamedBuilding[] => {
    const sheet = map.getSpriteSetResource(spriteSetId)?.data
    let found: readonly NamedBuilding[] = sheet ? namedBuildingsOf(sheet) : []
    events.emit(EngineEvent.SHEET_BUILDINGS_WANTED, { spriteSetId, use: (known) => (found = known) })
    return found
  }

/** The ids of the things some other part of the game needs where they stand. */
export function thingsNeeded(events: Events): ReadonlySet<string> {
  let needed: ReadonlySet<string> = new Set()
  events.emit(EngineEvent.NEEDED_THINGS_WANTED, { use: (known) => (needed = known) })
  return needed
}
