import type { EntityDefinition, GameProjectResource, MapResource } from '@pixelrpg/engine'
import { type DoorFacing, type DoorSide, mapCaption, mapSelectionFacts, type Tile, wayOutOfDoor } from '@pixelrpg/gjs'

import type { DoorTargetMapOption } from '../widgets/scene-editor/door-target-dialog.ts'
import type { DoorInfo, DoorMaps } from './arrival-flow.ts'
import { doorRoom, doorTo, standingRoom, wayBackOf } from './door-sides.ts'
import { freeArrival } from './free-arrival.ts'
import type { PlacedThing } from './placed-things.ts'
import { buildAtlasWorld } from './project-loader.ts'

/**
 * What the maps of the open game say about its doors: where a hero can stand
 * beside one, which door leads back, which maps one could lead to. It only
 * looks, and always at the maps as they are now.
 */
export class DoorsOfGame implements DoorMaps {
  constructor(private readonly resource: () => GameProjectResource | null) {}

  standingRoom(mapId: string, tile: Tile): DoorSide | null {
    return this._on(mapId, (map, library) => standingRoom(map, library, tile))
  }

  doorRoom(mapId: string, tile: Tile, definition: EntityDefinition, without?: string): DoorSide | null {
    return this._on(mapId, (map, library) => doorRoom(map, library, tile, definition, without))
  }

  freeArrival(mapId: string, tile: Tile, without?: string): Tile {
    return this._on(mapId, (map, library) => freeArrival(map, library, tile, without)) ?? tile
  }

  wayBackOf(mapId: string, door: DoorInfo): PlacedThing | null {
    return wayBackOf({ mapId, ...door }, this.resource()?.maps.get(door.teleport.targetMapId ?? ''))
  }

  doorTo(targetMapId: string, mapId: string, without?: string): ReturnType<typeof doorTo> {
    return this._on(mapId, (map, library) => doorTo(targetMapId, map, library, without))
  }

  /** Where the hero comes out of a door on `mapId`; `null` where there is no room to. */
  wayOut(mapId: string, { tile, teleport }: DoorInfo): { tile: Tile; facing: DoorFacing } | null {
    const room = this.standingRoom(mapId, tile)
    return room && wayOutOfDoor(room, teleport.facing)
  }

  /**
   * Every map a door could lead to. Its own is one of them: a staircase between
   * two floors drawn as one map is a door to itself.
   *
   * The words under a name are those of the map list beside World, `things`
   * included, or the two would read as two different sets of maps. They are not
   * taken from World itself: that is only brought up to date there, and would
   * count the doors as they were before this one.
   */
  targets(things: boolean): DoorTargetMapOption[] {
    const resource = this.resource()
    if (!resource) return []
    const { scenes, teleports } = buildAtlasWorld(resource)
    return scenes.map((scene) => ({
      id: scene.id,
      name: scene.name,
      subtitle: mapCaption(mapSelectionFacts(scene, teleports), { things }),
    }))
  }

  /** The same for `door` on `mapId`, each with the door that leads back already, but for the one that goes with this choice. */
  targetsOf(mapId: string, door: DoorInfo, things: boolean): DoorTargetMapOption[] {
    const old = this.wayBackOf(mapId, door)
    return this.targets(things).map((map) => {
      if (map.id === mapId) return map
      const there = this.doorTo(mapId, map.id, old?.mapId === map.id ? old.placement.id : undefined)
      return { ...map, wayBack: there?.name ?? null }
    })
  }

  private _on<T>(mapId: string, look: (map: MapResource, library: EntityDefinition[]) => T): T | null {
    const resource = this.resource()
    const map = resource?.maps.get(mapId)
    return map?.mapData ? look(map, resource?.data?.entityLibrary ?? []) : null
  }
}
