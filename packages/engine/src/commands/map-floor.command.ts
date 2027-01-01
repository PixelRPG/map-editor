import type { Scene } from 'excalibur'
import { MapScene } from '../scenes/map.scene.ts'
import { type MapData, type MapFloor, mapFloorError } from '../types/data/MapData.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import type { Command } from './types.ts'

/** Payload of {@link SetMapFloorCommand}; `null` = the map names none. */
export interface SetMapFloorPayload {
  before: MapFloor | null
  after: MapFloor | null
}

/**
 * Name another tile as what lies under everything on a map ({@link MapData.floor}):
 * the eraser gives it back, and new room at the edge is made of it. The tiles
 * that are there already are painted by a command of their own.
 *
 * `revert` and `reapply` leave a floor alone that a friend has named since.
 */
export class SetMapFloorCommand implements Command<SetMapFloorPayload> {
  static readonly KIND = 'map.floor'
  readonly kind = SetMapFloorCommand.KIND
  readonly label = 'Change ground of map'

  constructor(readonly payload: SetMapFloorPayload) {}

  apply(scene: Scene): void {
    this.write(scene, this.payload.after)
  }

  revert(scene: Scene): void {
    this.write(scene, this.payload.before, this.payload.after)
  }

  reapply(scene: Scene): void {
    this.write(scene, this.payload.after, this.payload.before)
  }

  /** Gives the map back the floor it has at this moment. */
  floorNow(scene: Scene): SetMapFloorCommand | null {
    const map = mapOf(scene)
    return map && new SetMapFloorCommand({ before: this.payload.after, after: map.floor ?? null })
  }

  /** With `instead` only a map that still names that one. */
  private write(scene: Scene, floor: MapFloor | null, instead?: MapFloor | null): void {
    const map = mapOf(scene)
    if (!map) return
    // It can come from a friend, and a map with a broken one would lose it at the next start.
    const problem = floor === null ? null : mapFloorError(floor)
    if (problem) {
      console.warn(`[SetMapFloor] ${problem} — command skipped`)
      return
    }
    if (instead !== undefined && !sameJsonValue(map.floor ?? null, instead)) return
    if (floor === null) delete map.floor
    else map.floor = { ...floor }
  }
}

const mapOf = (scene: Scene): MapData | null =>
  scene instanceof MapScene ? (scene.mapResource?.mapData ?? null) : null
