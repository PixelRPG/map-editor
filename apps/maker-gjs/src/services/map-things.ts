import {
  basePlacementDefinition,
  type EntityDefinition,
  type EntityState,
  type GameProjectData,
  type MapData,
  nameText,
  namedOnMap,
  type ObjectPlacement,
  type PlacementOverrides,
  placementOverridesFrom,
  resolvePlacementDefinition,
  textLanguages,
} from '@pixelrpg/engine'
import type { AskingPlace, MapAnswer } from '@pixelrpg/gjs'
import {
  type DoorFacing,
  readDoorTeleport,
  type Tile,
  withDoorTarget,
  withDoorTargetComponents,
  withoutDoorTarget,
} from '@pixelrpg/gjs/door-target'

import { withEntityMapAnswer } from './action-asker.ts'
import type { DoorInfo } from './arrival-flow.ts'
import { withChosenItemPicture } from './item-picture.ts'
import type { Renamed } from './same-name.ts'
import type { StarterPack } from './starter-packs.ts'

/** The steps on the open map that change a thing. Each answers whether it was done. */
export interface ThingSteps {
  setPlacementOverrides(
    placementId: string,
    overrides: PlacementOverrides | undefined,
    origin?: string,
    states?: readonly EntityState[],
  ): boolean
  removeObject(placementId: string): boolean
}

export interface MapThingsHost {
  /** The map as the engine changes it, not a copy: a thing that was moved a moment ago reads right. */
  map(): MapData | null
  library(): readonly EntityDefinition[]
  project(): GameProjectData | null | undefined
  packs(): readonly StarterPack[]
  steps(): ThingSteps | null | undefined
  /** `isTyped`: just as it was typed into the page of the thing, which shows it already. */
  changed(placementId: string, isTyped: boolean): void
  renamed(renamed: Renamed): void
  deleted(name: string): void
}

/**
 * The things on the open map: what each is, and how a change of one is kept.
 *
 * A thing from the library keeps only what differs from there, whoever changed
 * it: a hand on its page, a door that got its map, an answer shown on the map.
 * What is set back to the library's value stops being its own, so that a map
 * does not fill up with copies of the library.
 */
export class MapThings {
  constructor(private readonly _host: MapThingsHost) {}

  /** As it lies on the map now; `null` when it is gone. */
  placement(placementId: string): ObjectPlacement | null {
    return this._host.map()?.objectPlacements?.find(({ id }) => id === placementId) ?? null
  }

  /** What it is, its own changes included. */
  definition(placementId: string): EntityDefinition | null {
    const placement = this.placement(placementId)
    return placement ? resolvePlacementDefinition(placement, this._host.library()) : null
  }

  /** What it is called; `null` when it is gone. */
  nameOf(placementId: string): string | null {
    return this.definition(placementId)?.name ?? null
  }

  /** `false` when nothing went. */
  remove(placementId: string): boolean {
    const name = this.nameOf(placementId) ?? ''
    if (!this._host.steps()?.removeObject(placementId)) return false
    this._host.deleted(name)
    return true
  }

  /**
   * An edit of the page of a thing. The id comes from the page, so that one
   * that arrives late cannot land on the thing that is chosen by now.
   */
  editFromPage(placementId: string, entityJson: string): boolean {
    let sent: EntityDefinition
    try {
      sent = JSON.parse(entityJson) as EntityDefinition
    } catch {
      return false
    }
    return this._keep(placementId, sent, true)
  }

  /** Make it `edited`. */
  change(placementId: string, edited: EntityDefinition): boolean {
    // As a file has it: a field that is set to nothing is none.
    return this._keep(placementId, JSON.parse(JSON.stringify(edited)) as EntityDefinition, false)
  }

  /** Store what was shown on a map in the action at `place` of a thing's list, in one undo step. */
  answerAction(placementId: string, place: AskingPlace, answer: MapAnswer): boolean {
    const definition = this.definition(placementId)
    const edited = definition && withEntityMapAnswer(definition, place, answer)
    return !!edited && this.change(placementId, edited)
  }

  /**
   * What there is to know about a door, or `null` for what is none. Facts and
   * not the id: whoever asks about a door opens another map meanwhile, and
   * would read the things of that one.
   */
  door(placementId: string): DoorInfo | null {
    const placement = this.placement(placementId)
    const definition = this.definition(placementId)
    const teleport = definition && readDoorTeleport(definition.components)
    if (!placement || !definition || !teleport) return null
    const tile = { x: placement.tileX, y: placement.tileY }
    return { tile, definition, teleport, libraryId: placement.defId ?? null }
  }

  /** Let a door lead to `tile` of a map: the write that ends the "Goes to" flow (REDESIGN § 6.2). */
  pointDoor(placementId: string, targetMapId: string, tile: Tile, facing?: DoorFacing): boolean {
    const door = this.door(placementId)
    if (!door) return false
    const teleport = { ...door.teleport, facing: door.teleport.facing ?? facing }
    return this._setTeleport(placementId, door, withDoorTarget(teleport, targetMapId, tile))
  }

  /**
   * Take a door's destination away: *Remove* of the World page (REDESIGN
   * § 6.2). What stays is a door that goes nowhere, with its picture and its
   * place, which World draws as a red stub.
   */
  clearDoor(placementId: string): boolean {
    const door = this.door(placementId)
    return door !== null && this._setTeleport(placementId, door, withoutDoorTarget(door.teleport))
  }

  private _setTeleport(
    placementId: string,
    { definition }: DoorInfo,
    teleport: Parameters<typeof withDoorTargetComponents>[1],
  ): boolean {
    const components = withDoorTargetComponents(definition.components, teleport) as EntityDefinition['components']
    return this.change(placementId, { ...definition, components })
  }

  private _keep(placementId: string, sent: EntityDefinition, isFromPage: boolean): boolean {
    const placement = this.placement(placementId)
    const library = this._host.library()
    const base = placement && basePlacementDefinition(placement, library)
    if (!base) return false
    const project = this._host.project()
    const before = resolvePlacementDefinition(placement, library)
    const packs = this._host.packs()
    const edited = before && project ? withChosenItemPicture(before, sent, { project, packs }) : sent
    const names = before && { before, base, own: placement.overrides }
    const overrides = placementOverridesFrom(base, names ? namedOnMap(edited, names, textLanguages(project)) : edited)
    // Read now: the step below changes the map these come from.
    const own = placement.inline ?? placement.overrides
    const ownName = own?.name ? nameText(own, textLanguages(project)) : null
    const mapId = this._host.map()?.id
    if (!this._host.steps()?.setPlacementOverrides(placementId, overrides, undefined, edited.states)) return false
    // With another item the picture has changed too, and the page does not know that yet.
    this._host.changed(placementId, isFromPage && edited === sent)
    if (before && mapId && edited.name !== before.name) {
      this._host.renamed({ holder: { kind: 'placement', mapId, id: placementId }, own: ownName, before: before.name })
    }
    return true
  }
}
