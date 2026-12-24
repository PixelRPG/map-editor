import type { ArrivalPickRequest, Command, EntityDefinition } from '@pixelrpg/engine'
import { type DoorSide, type DoorTeleport, planDoorBack, type Tile, withDoorTargetComponents } from '@pixelrpg/gjs'
import type { DoorTargetChoice } from '../widgets/scene-editor/door-target-dialog.ts'

/**
 * What the flow needs to know about the door it is re-pointing. Read off
 * the LIVE map data, once, when the flow starts — the trip through the
 * target map ends with a reload of this map, so anything read later
 * would come from a different `MapData` object.
 */
export interface DoorInfo {
  /** The door's own tile on the source map. */
  tile: Tile
  /** Its resolved definition (library entry + this placement's overrides). */
  definition: EntityDefinition
  /** Its teleport component — what makes it a door at all. */
  teleport: DoorTeleport
}

/**
 * Whoever a map and a tile are being picked for: a door, or a teleport
 * action in the list of a thing, a routine or an item. The flow knows how to
 * ask; the asker knows what the answer is for and how to be shown again.
 */
export interface ArrivalAsker {
  /** The map it is on; `null` for a list in the Library, a routine or an item. */
  readonly mapId: string | null
  /** The map it goes to so far. */
  readonly targetMapId: string | null
  /** Set for a door only: what the offer of a door back needs. */
  readonly door?: DoorInfo
  /** A map was chosen and is about to show: close what would cover it. */
  leave(): void
  /** Store the answer; its own map, if it is on one, is open. `false` when it is gone. */
  point(targetMapId: string, tile: Tile): boolean
  /** Show it as it was when it asked; `then` runs once it is on screen. */
  comeBack(then: () => void): void
  /** The person tapped Cancel in the pick banner. */
  reportCancelled(): void
  reportTargetSet(targetMapId: string): void
  /** The answer could not be stored. */
  reportFailed(): void
  /** The person went somewhere else instead of answering. */
  abandoned?(): void
}

/**
 * The window-owned pieces of the REDESIGN § 6.2 "Goes to" flow. Every
 * user-facing sentence is a `report*` callback rather than a
 * `showToast(_('…'))` call in here, for the reason
 * `SceneNavigatorContext` documents: a service that imports `gettext`
 * cannot be reached from a spec.
 */
export interface ArrivalFlowContext {
  /** Where the hero can stand next to `tile` of a map; `null` for a map that is gone. */
  standingRoom(mapId: string, tile: Tile): DoorSide | null
  /** Where the door `definition` can be put next to `tile` of a map. */
  doorRoom(mapId: string, tile: Tile, definition: EntityDefinition): DoorSide | null
  /** Present the map picker; the callback fires only if a map was chosen. */
  askForMap(asker: ArrivalAsker, onChoose: (choice: DoorTargetChoice) => void): void
  /** Open a map in the scene editor, calling back once it is hydrated. */
  openMap(mapId: string, onReady: () => void): void
  /** Arm (or, with `null`, disarm) the active map's arrival pick. */
  armPick(request: ArrivalPickRequest | null): void
  /** Strip the editor chrome down to the pick banner, or put it back. */
  setPicking(picking: boolean): void
  /** Stamp a placement carrying its own definition on the active map; the command that did it, or `null`. */
  placeInline(definition: EntityDefinition, tile: Tile): Command | null
  /** Make `command`, done on `mapId`, part of the newest undo step of the active map. */
  joinNewestStep(mapId: string, command: Command): void
  /** The door back could not be placed, but the door itself is set. */
  reportDoorBackFailed(): void
}

/** The question in flight, from the picker's answer to the tap. */
interface PendingPick {
  readonly askId: string
  readonly asker: ArrivalAsker
  readonly targetMapId: string
  readonly addDoorBack: boolean
}

/**
 * REDESIGN § 6.2 step by step: ask which map somebody goes to, open that
 * map with every other affordance taken away, take one tap as the
 * arrival tile, optionally leave a door back on it, then come home, store
 * the answer and show who asked as it was.
 *
 * ### Two commands, one undo step
 *
 * A door with a door back is two edits on two maps, and each map has an
 * undo stack of its own that ends when the map is left. So the door back
 * goes down while the target map is still active, the teleport write
 * happens after the trip home, and the first is then joined to the second:
 * one undo there takes back everything the one choice did, on both maps.
 */
export class ArrivalFlow {
  private _pending: PendingPick | null = null
  private _asked = 0

  constructor(private readonly ctx: ArrivalFlowContext) {}

  /** Whether a map is currently waiting for its arrival tap. */
  get picking(): boolean {
    return this._pending !== null
  }

  /** Ask where `asker` goes. Nothing about it changes before the tap. */
  start(asker: ArrivalAsker): void {
    this.ctx.askForMap(asker, ({ targetMapId, addDoorBack }) => {
      asker.leave()
      this._beginPick({
        askId: `ask-${++this._asked}`,
        asker,
        targetMapId,
        addDoorBack: addDoorBack && asker.door !== undefined,
      })
    })
  }

  /**
   * Open the chosen map and arm the tap.
   *
   * A door to its own map (a staircase between two floors authored as
   * one map) skips the navigation: re-opening the map that is already
   * open would tear the engine down and build it back up for nothing,
   * and the selection the flow still needs lives on that scene.
   */
  private _beginPick(pending: PendingPick): void {
    this._pending = pending
    const arm = (): void => {
      // Guard against a second flow having started in the meantime: the
      // navigation is async and `start` is one tap away at any time.
      if (this._pending !== pending) return
      this.ctx.armPick({ askId: pending.askId })
      this.ctx.setPicking(true)
    }
    if (pending.targetMapId === pending.asker.mapId) arm()
    else this.ctx.openMap(pending.targetMapId, arm)
  }

  /**
   * The pick banner's Cancel: give the person back what they came
   * from. Leaving them on the target map would be a navigation they
   * never asked for — they went there to answer a question and then
   * withdrew it.
   */
  cancel(): void {
    const pending = this._pending
    if (!pending) return
    this._disarm()
    this._goHome(pending, () => pending.asker.comeBack(() => pending.asker.reportCancelled()))
  }

  /**
   * Drop the flow without navigating or saying anything — for leaving
   * the map editor altogether while a pick is armed. The engine's half
   * of the arming dies with the scene, but the chrome's does not, so a
   * re-entry would otherwise come up showing the pick banner.
   */
  abandon(): void {
    const pending = this._pending
    if (!pending) return
    this._disarm()
    pending.asker.abandoned?.()
  }

  private _disarm(): void {
    this._pending = null
    this.ctx.armPick(null)
    this.ctx.setPicking(false)
  }

  /** Whoever is on no map finds its own way back. */
  private _goHome({ asker, targetMapId }: PendingPick, then: () => void): void {
    if (asker.mapId === null || asker.mapId === targetMapId) then()
    else this.ctx.openMap(asker.mapId, then)
  }

  /**
   * A tap on the target map answered the question (the engine's
   * `ARRIVAL_PICK_REQUESTED`). Place the door back while that map is
   * still the active one, then go home and store the answer.
   */
  arrivalPicked(request: ArrivalPickRequest & { targetMapId: string; coords: { x: number; y: number } }): void {
    const pending = this._pending
    if (!pending) return
    // The arming carries its question, so a stale event from an earlier
    // flow cannot answer the current one.
    if (request.askId !== pending.askId || request.targetMapId !== pending.targetMapId) return

    const { asker, targetMapId } = pending
    const arrival: Tile = { x: request.coords.x, y: request.coords.y }
    this._disarm()

    const doorBack = pending.addDoorBack ? this._placeDoorBack(asker, targetMapId, arrival) : null

    this._goHome(pending, () => {
      const isSet = asker.point(targetMapId, arrival)
      if (isSet && doorBack) this.ctx.joinNewestStep(targetMapId, doorBack)
      asker.comeBack(() => {
        if (!isSet) return asker.reportFailed()
        asker.reportTargetSet(targetMapId)
        if (pending.addDoorBack && !doorBack) this.ctx.reportDoorBackFailed()
      })
    })
  }

  /**
   * Leave a return door on the target map, built from the door the
   * person is editing: same sprite, same collider, same trigger, only
   * the destination rewritten. That is what makes it look like a door —
   * a bare teleport component draws nothing.
   *
   * It is placed INLINE rather than as a library reference because the
   * source door itself usually is one (every door in the sample project
   * carries its own definition and the entity library holds no door
   * entry), and copying a resolved definition is the only way to match
   * a door that exists nowhere else.
   *
   * The `label` is deliberately dropped: it named the FORWARD door's
   * destination, and carrying it over would label the way back with the
   * name of the room it leads out of.
   *
   * No `layerId`, i.e. the active layer — the same one a hand-placed
   * Thing lands on. A padlocked active layer therefore refuses the
   * placement, which is reported rather than worked around: silently
   * writing to another layer would put the door somewhere the person
   * cannot see it.
   */
  private _placeDoorBack({ door, mapId }: ArrivalAsker, targetMapId: string, arrival: Tile): Command | null {
    if (!door || mapId === null) return null
    const source = this.ctx.standingRoom(mapId, door.tile)
    const beside = this.ctx.doorRoom(targetMapId, arrival, door.definition)
    const plan = source && beside && planDoorBack({ source, arrival: beside, facing: door.teleport.facing })
    if (!plan) return null
    const definition: EntityDefinition = {
      ...door.definition,
      components: withDoorTargetComponents(door.definition.components, {
        type: 'teleport',
        targetMapId: mapId,
        targetTileX: plan.targetTile.x,
        targetTileY: plan.targetTile.y,
        facing: plan.facing,
      }),
    }
    return this.ctx.placeInline(definition, plan.placeAt)
  }
}
