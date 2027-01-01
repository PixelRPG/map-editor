import type { EventEmitter } from 'excalibur'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { PaintCellsCommand } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'
import { mayEditNow } from '../play-line/edit-in-run.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { EngineEventMap } from '../types/index.ts'
import { goesWithHouses } from './house-goes.ts'
import { buildingsKnown, thingsNeeded } from './known-to-host.ts'
import { type BuildingOnMap, roomForBuilding, whoStepsAside } from './lay-building.ts'
import type { MapBounds } from './map-bounds.ts'
import { bringRoof, type Execute, layPiece } from './map-piece.ts'
import { zoneSteps } from './zone-steps.ts'

export interface LayBuildingRequest extends BuildingOnMap {
  readonly scene: MapScene
  readonly bounds: MapBounds
  readonly events: EventEmitter<EngineEventMap>
}

/** Lay a building as one step, which is the answer; `null` when nothing changed. */
export function layBuilding(request: LayBuildingRequest, execute: Execute): Command | null {
  let step: Command | null = null
  // Also the door, which its piece would join to its tiles: with something cleared first those are no step themselves.
  const run = (command: Command) => {
    execute(command, step ?? undefined)
    step ??= command
  }
  const { scene, events } = request
  const { mapResource: map, entityLibrary = [] } = scene
  if (!map?.mapData) return null
  // First of all: without its ridge it is no house, and what makes room for it stays then.
  if (!bringRoof(request, run)) return null
  const goes = goesWithHouses({ map, buildingsOf: buildingsKnown(map, events) }, entityLibrary, request, () =>
    thingsNeeded(events),
  )
  const cells = roomForBuilding(map, request)
  const [first] = cells
  if (first) run(new PaintCellsCommand({ layerId: first.layerId, label: { verb: 'stamp' }, cells }))
  for (const placement of goes.things) run(new RemoveObjectCommand({ placement }))
  const zones = map.mapData.zones ?? []
  const left = zones.filter((zone) => !goes.zones.includes(zone))
  for (const stepOf of zoneSteps(zones, left)) {
    const command = stepOf(map.mapData)
    // An area stays in a run with friends, where it cannot change.
    if (command && mayEditNow(scene, command)) run(command)
  }
  layPiece(request, run)
  for (const { placement, to } of whoStepsAside(map, entityLibrary, request)) {
    const moved = { ...placement, tileX: to.x, tileY: to.y }
    run(new PlaceObjectCommand({ placement: moved, replaced: placement }))
  }
  return step
}
