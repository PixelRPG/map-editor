import type { Engine as ExcaliburEngine, Scene } from 'excalibur'
import { TileCommand } from '../commands/paint-tile.command.ts'
import type { Command, CommandDirection } from '../commands/types.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { livingMaps } from '../services/scene-life.ts'
import { applyUnder, type DecodedOperation, onClosedMap, type OwnEdit } from '../sync/apply-operation.ts'

export interface OtherMapsHost {
  readonly excalibur: ExcaliburEngine
  map(mapId: string): MapResource | undefined
  currentMapId(): string | null
  /** While a map change is under way the scene being built has its record of the tiles already. */
  isChanging(): boolean
  /** An edit was done to a map that is not on the screen; the rest the events of the engine tell. */
  built(mapId: string, command: Command, direction: CommandDirection): void
}

/**
 * Edits of maps that are not on the screen here. Mostly nobody is there, and only the data
 * changes. But a friend may walk about on one, and then its things are bodies.
 */
export class OtherMaps {
  constructor(private readonly host: OtherMapsHost) {}

  /** See `Engine.releaseMap`. */
  release(mapId: string): void {
    const map = this.host.map(mapId)
    if (!map) return
    if (mapId === this.host.currentMapId() || this.worldOf(map) || this.host.isChanging()) map.syncShadowToMapData()
    else map.releaseTileMaps()
  }

  /** Do something with the map: in its world while somebody plays on it, else with its data. */
  on<T>(map: MapResource, work: (scene: MapScene) => T): T {
    const world = this.worldOf(map)
    if (!world) return onClosedMap(map, work)
    const done = work(world)
    // It is saved from its data, and nobody asks a map for that which is not on the screen.
    map.syncShadowToMapData()
    return done
  }

  /** See `Engine.editOtherMap`. */
  edit(map: MapResource, mapId: string, edit: DecodedOperation, own: readonly OwnEdit[]): void {
    this.release(mapId)
    this.on(map, (scene) => applyUnder(scene, edit, own))
    // Tiles of ours stay where they are, so there is nothing to tell of them.
    const again = own.filter(({ command }) => !(command instanceof TileCommand))
    for (const { command, direction } of [edit, ...again]) this.host.built(mapId, command, direction)
  }

  private worldOf(map: MapResource): MapScene | undefined {
    const isOfMap = (scene: Scene): scene is MapScene => scene instanceof MapScene && scene.mapResource === map
    return livingMaps(this.host.excalibur).find(isOfMap)
  }
}
