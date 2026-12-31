import type {
  ArrivalPickRequest,
  Command,
  EntityDefinition,
  MoveStep,
  PlaceObjectCommand,
  WayTap,
} from '@pixelrpg/engine'
import {
  type ActionMapQuestion,
  type DoorFacing,
  type DoorSide,
  type DoorTeleport,
  type MapAnswer,
  planDoorBack,
  type Tile,
  withDoorTargetComponents,
} from '@pixelrpg/gjs'
import type { ActionHome } from './action-asker.ts'
import type { PlacedThing } from './placed-things.ts'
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
  /** The entry of the library it is; `null` for one that carries its own definition. */
  libraryId?: string | null
}

/**
 * Whoever something is being shown on a map for: a door, or an action in the
 * list of a thing, a routine or an item. The flow knows how to ask; the asker
 * knows what the answer is for and how to be shown again.
 */
export interface ArrivalAsker {
  /** Whose list the action is in; unset for a door. */
  readonly home?: ActionHome
  /** The map it is on; `null` for a list in the Library, a routine or an item. */
  readonly mapId: string | null
  readonly question: ActionMapQuestion
  /** Set for a door only: what the offer of a door back needs. */
  readonly door?: DoorInfo
  /** A map was chosen and is about to show: close what would cover it. */
  leave(): void
  /** Store the answer; its own map, if it is on one, is open. `false` when it is gone. */
  answer(answer: MapAnswer): boolean
  /** Show it as it was when it asked; `then` runs once it is on screen. */
  comeBack(then: () => void): void
  /** The person tapped Cancel in the pick banner. */
  reportCancelled(): void
  /**
   * `moved`: nobody could stand on the tile that was tapped, so it is the nearest free one.
   * `back`: the door that leads back from there, one that was made now or one that was there.
   */
  reportSet(answer: MapAnswer, moved: boolean, back: WayBack | null): void
  /** The answer could not be stored. */
  reportFailed(): void
  /** The person went somewhere else instead of answering. */
  abandoned?(): void
}

/** A door that leads back from where a door leads. */
export interface WayBack {
  readonly mapId: string
  readonly placementId: string
  readonly isNew: boolean
}

/** The map to answer on. */
export interface MapChoice extends DoorTargetChoice {
  /** For a walk: the thing on that map whose list it is in, or `''` when nobody can say which. */
  readonly ownerId?: string
  /** Where one arrives, for a map that was made for this question: nothing to show, nobody leaves their map. */
  readonly arrival?: { readonly tile: Tile; readonly facing: DoorFacing }
}

/** What the flow asks the maps of the game about doors (`DoorsOfGame`). */
export interface DoorMaps {
  /** Where the hero can stand next to `tile` of a map; `null` for a map that is gone. */
  standingRoom(mapId: string, tile: Tile): DoorSide | null
  /** Where the door `definition` can be put next to `tile` of a map, once the thing `without` is gone. */
  doorRoom(mapId: string, tile: Tile, definition: EntityDefinition, without?: string): DoorSide | null
  /** The tile of a map a hero sent to `tile` can stand on, once the thing `without` is gone. */
  freeArrival(mapId: string, tile: Tile, without?: string): Tile
  /** The way back that was laid when the door on `mapId` was last told where it leads. */
  wayBackOf(mapId: string, door: DoorInfo): PlacedThing | null
  /** A door on `mapId` that leads to `targetMapId`, once the thing `without` is gone. */
  doorTo(targetMapId: string, mapId: string, without?: string): PlacedThing | null
}

/**
 * The window-owned pieces of the REDESIGN § 6.2 "Goes to" flow. Every
 * user-facing sentence is a `report*` callback rather than a
 * `showToast(_('…'))` call in here, for the reason
 * `SceneNavigatorContext` documents: a service that imports `gettext`
 * cannot be reached from a spec.
 */
export interface ArrivalFlowContext {
  /** Take a thing off a map, open or not; the command that did it, or `null`. */
  takeOff(thing: PlacedThing): Command | null
  /** Find the map to answer on, with the map picker if there is a choice; the callback fires only if there is one. */
  askForMap(asker: ArrivalAsker, onChoose: (choice: MapChoice) => void): void
  /** Open a map in the scene editor, calling back once it is hydrated. */
  openMap(mapId: string, onReady: () => void): void
  /** Arm (or, with `null`, disarm) the active map's arrival pick. */
  armPick(request: ArrivalPickRequest | null): void
  /** Give the taps on the active map to the way of a walk; `null` ends that. */
  armWay(way: { askId: string; ownerId: string; question: WayQuestion } | null): void
  /** The steps drawn so far. */
  drawnSteps(): readonly MoveStep[]
  /** Take the last piece of the way back. */
  undoWay(): void
  /** Say in the banner what the next tap on the way does, and what came of the last one. */
  showWay(question: WayQuestion, did: WayTap | null): void
  /** Strip the editor chrome down to the pick banner, or put it back. */
  setPicking(picking: ActionMapQuestion['kind'] | null): void
  /** Stamp a placement carrying its own definition on the active map; the command that did it, or `null`. */
  placeInline(definition: EntityDefinition, tile: Tile): PlaceObjectCommand | null
  /** Make `command`, done on `mapId`, part of the newest undo step of the active map. */
  joinNewestStep(mapId: string, command: Command): void
  /** A door leads to the map that was made for it (`true`), or could not. */
  reportMade(mapId: string, isSet: boolean): void
  /** The door back could not be placed, but the door itself is set. `hasRoom`: there is a tile for it, but no layer takes it. */
  reportDoorBackFailed(hasRoom: boolean): void
}

type WayQuestion = Extract<ActionMapQuestion, { kind: 'way' }>

/** The question in flight, from the picker's answer to the tap. */
interface PendingPick {
  readonly askId: string
  readonly asker: ArrivalAsker
  readonly targetMapId: string
  readonly addDoorBack: boolean
  readonly ownerId: string
}

/**
 * REDESIGN § 6.2 step by step: ask which map somebody goes to, open that
 * map with every other affordance taken away, take one tap as the
 * arrival tile, optionally leave a door back on it, then come home, store
 * the answer and show who asked as it was.
 *
 * Where the camera looks is asked the same way. The way of a walk takes many
 * taps, so it is the one question that Done and Escape answer: what is drawn
 * is stored, as one step.
 *
 * ### Two commands, one undo step
 *
 * A door with a door back is two edits on two maps, and each map has an
 * undo stack of its own that ends when the map is left. So the door back
 * goes down while the target map is still active, the teleport write
 * happens after the trip home, and the first is then joined to the second:
 * one undo there takes back everything the one choice did, on both maps.
 * The way back of the choice before belongs to it as well: it goes in the
 * same step, or it would lead home from where nobody arrives any more.
 */
export class ArrivalFlow {
  private _pending: PendingPick | null = null
  private _asked = 0

  constructor(
    private readonly maps: DoorMaps,
    private readonly ctx: ArrivalFlowContext,
  ) {}

  /** Whether a map is currently waiting for its arrival tap. */
  get picking(): boolean {
    return this._pending !== null
  }

  /** Ask where `asker` goes. Nothing about it changes before the tap. */
  start(asker: ArrivalAsker): void {
    this.ctx.askForMap(asker, (choice) => this.choose(asker, choice))
  }

  /** Go on with a map that is chosen already. */
  choose(asker: ArrivalAsker, { targetMapId, addDoorBack, ownerId = '', arrival }: MapChoice): void {
    if (arrival) {
      this.ctx.reportMade(targetMapId, this._lead(asker, { kind: 'arrival', mapId: targetMapId, ...arrival }))
      return
    }
    asker.leave()
    this._beginPick({
      askId: `ask-${++this._asked}`,
      asker,
      targetMapId,
      addDoorBack: addDoorBack && asker.door !== undefined,
      ownerId,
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
      const { question } = pending.asker
      if (question.kind === 'way') this.ctx.armWay({ askId: pending.askId, ownerId: pending.ownerId, question })
      else this.ctx.armPick({ askId: pending.askId })
      this.ctx.setPicking(question.kind)
      if (question.kind === 'way') this.ctx.showWay(question, null)
    }
    if (pending.targetMapId === pending.asker.mapId) arm()
    else this.ctx.openMap(pending.targetMapId, arm)
  }

  /** The way that is being drawn, or `null`. */
  private get _way(): { pending: PendingPick; question: WayQuestion } | null {
    const pending = this._pending
    const question = pending?.asker.question
    return pending && question?.kind === 'way' ? { pending, question } : null
  }

  /** A tap on the map went on with the way, or could not. */
  wayTapped(askId: string, did: WayTap): void {
    const way = this._way
    if (way?.pending.askId === askId) this.ctx.showWay(way.question, did)
  }

  /** Undo while a way is drawn takes its last piece back; `false` when none is drawn. */
  undoTap(): boolean {
    const way = this._way
    if (!way) return false
    this.ctx.undoWay()
    this.ctx.showWay(way.question, null)
    return true
  }

  /** The drawn way as an answer, or `null` when nothing about it changed. */
  private _drawnAnswer({ question }: { question: WayQuestion }): MapAnswer | null {
    const steps = this.ctx.drawnSteps()
    const before = question.walks.at(-1)?.steps
    return JSON.stringify(steps) === JSON.stringify(before) ? null : { kind: 'way', steps }
  }

  /** The button of the banner, and Escape: a way is done, any other question is taken back. */
  end(): void {
    const way = this._way
    if (!way) {
      this.cancel()
      return
    }
    const answer = this._drawnAnswer(way)
    this._disarm()
    this._goHome(way.pending, () => this._store(way.pending, answer))
  }

  /** Store `answer` (`null`: leave it as it was) and show who asked. */
  private _store({ asker }: PendingPick, answer: MapAnswer | null): void {
    const isSet = answer !== null && asker.answer(answer)
    asker.comeBack(() => {
      if (isSet) asker.reportSet(answer, false, null)
      else if (answer) asker.reportFailed()
    })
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
    // What is drawn is not lost: its map is still there for this one moment.
    const drawn = this._way && this._drawnAnswer(this._way)
    this._disarm()
    if (drawn) pending.asker.answer(drawn)
    pending.asker.abandoned?.()
  }

  private _disarm(): void {
    this._pending = null
    this.ctx.armPick(null)
    this.ctx.armWay(null)
    this.ctx.setPicking(null)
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
    const tapped: Tile = { x: request.coords.x, y: request.coords.y }
    this._disarm()

    const old = this._oldWayBack(asker)
    const going = old?.mapId === targetMapId ? old.placement.id : undefined
    const arrival = asker.question.kind === 'look' ? tapped : this.maps.freeArrival(targetMapId, tapped, going)
    const moved = arrival.x !== tapped.x || arrival.y !== tapped.y
    const laid = pending.addDoorBack ? this._placeDoorBack(asker, targetMapId, arrival, going) : null
    const doorBack = laid?.command ?? null
    const back = this._wayBack(asker, targetMapId, doorBack, going)
    const answer: MapAnswer =
      asker.question.kind === 'look'
        ? { kind: 'look', tile: arrival }
        : { kind: 'arrival', mapId: targetMapId, tile: arrival }

    this._goHome(pending, () => {
      const isSet = this._lead(asker, answer, old, doorBack)
      if (!isSet && doorBack) this._takeBack(targetMapId, doorBack, targetMapId === asker.mapId)
      asker.comeBack(() => {
        if (!isSet) return asker.reportFailed()
        asker.reportSet(answer, moved, back)
        if (laid && !doorBack) this.ctx.reportDoorBackFailed(laid.hasRoom)
      })
    })
  }

  /** Looked up while the map it is on is still open: nobody can say later which door came just now. */
  private _wayBack(
    { door, mapId }: ArrivalAsker,
    targetMapId: string,
    doorBack: PlaceObjectCommand | null,
    going?: string,
  ): WayBack | null {
    if (!door || mapId === null) return null
    if (doorBack) return { mapId: targetMapId, placementId: doorBack.payload.placement.id, isNew: true }
    const there = this.maps.doorTo(mapId, targetMapId, going)
    return there && { mapId: targetMapId, placementId: there.placement.id, isNew: false }
  }

  /** Store `answer` as one step with the door back, and without the way back of the choice before. */
  private _lead(
    asker: ArrivalAsker,
    answer: MapAnswer,
    old = this._oldWayBack(asker),
    doorBack: PlaceObjectCommand | null = null,
  ): boolean {
    if (!asker.answer(answer)) return false
    if (doorBack && answer.kind === 'arrival') this.ctx.joinNewestStep(answer.mapId, doorBack)
    // Only now: a door that still leads where it did keeps its way back.
    const gone = old && this.ctx.takeOff(old)
    if (old && gone) this.ctx.joinNewestStep(old.mapId, gone)
    return true
  }

  private _oldWayBack({ door, mapId }: ArrivalAsker): PlacedThing | null {
    return door && mapId !== null ? this.maps.wayBackOf(mapId, door) : null
  }

  /** The door back leads home from where nobody arrives. `isHere`: it is on the open map, where both are one step. */
  private _takeBack(mapId: string, { payload }: PlaceObjectCommand, isHere: boolean): void {
    const gone = this.ctx.takeOff({ mapId, placement: payload.placement })
    if (gone && isHere) this.ctx.joinNewestStep(mapId, gone)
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
   * Which layer it lands on is the host's to find. The answer says
   * whether there was a tile for it, so that what failed can be named.
   */
  private _placeDoorBack(
    { door, mapId }: ArrivalAsker,
    targetMapId: string,
    arrival: Tile,
    going?: string,
  ): { command: PlaceObjectCommand | null; hasRoom: boolean } {
    const noRoom = { command: null, hasRoom: false }
    if (!door || mapId === null) return noRoom
    const source = this.maps.standingRoom(mapId, door.tile)
    const beside = this.maps.doorRoom(targetMapId, arrival, door.definition, going)
    const plan = source && beside && planDoorBack({ source, arrival: beside, facing: door.teleport.facing })
    if (!plan) return noRoom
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
    return { command: this.ctx.placeInline(definition, plan.placeAt), hasRoom: true }
  }
}
