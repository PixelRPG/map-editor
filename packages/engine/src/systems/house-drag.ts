import type { Actor, EventEmitter } from 'excalibur'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { PaintCellsCommand } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'
import { mayEditNow } from '../play-line/edit-in-run.ts'
import type { PieceStamp } from '../resource/tile-stamp.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { withZonesMoved } from '../services/house-belongings.ts'
import { type GoesWithHouses, goesWithHouses, partsOfHouses, withPartsOnly } from '../services/house-goes.ts'
import type { HouseMarks } from '../services/house-marks.ts'
import { lookAtPlace } from '../services/house-place.ts'
import { buildingsKnown, thingsNeeded } from '../services/known-to-host.ts'
import { type BuildingOnMap, onMap, whoStepsAside } from '../services/lay-building.ts'
import { boundsOf } from '../services/map-bounds.ts'
import {
  editorOfLayer,
  type Execute,
  fitPiece,
  isInArea,
  type PieceArea,
  type TilePoint,
} from '../services/map-piece.ts'
import {
  doorwayOf,
  houseAt,
  type HouseInHand,
  type HouseMap,
  type HouseOnMap,
  isPartlyClosed,
  layHouse,
  takeHouse,
  thingsOfHouse,
} from '../services/move-house.ts'
import { setOpenStroke } from '../services/open-stroke.ts'
import { thingCommands } from '../services/piece-things.ts'
import { findPlacementActor } from '../services/selection-highlight.ts'
import { StrokeSession } from '../services/stroke-session.ts'
import { zoneSteps } from '../services/zone-steps.ts'
import type { ObjectPlacement, ZoneData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap, type HouseVerb } from '../types/index.ts'

/** What is seen of a marked house: its frame, and while it is held the house itself and what it does to the place. */
export interface SeenHouse {
  readonly area: PieceArea
  readonly held?: HouseMarks & { readonly stamp: PieceStamp; readonly words: readonly string[] }
}

export interface HouseHands {
  execute(scene: MapScene, ...edit: Parameters<Execute>): void
  /** Draw it, or nothing with `null`. */
  show(seen: SeenHouse | null): void
  /** The drag ended before the finger lifted, which from here on does nothing. */
  spent(): void
}

interface Marked {
  readonly scene: MapScene
  readonly house: HouseOnMap
  /** The tile of it that was tapped, counted from its top left one: that comes to where somebody taps next. */
  readonly grip: TilePoint
  /** The house and what is in it, as one text. */
  readonly look: string
  /** The ids of what it was put down on a moment ago: whoever moves it on leaves that there. */
  readonly strangers?: ReadonlySet<string>
}

/** The house while it is off the map, or a copy of it. Only the canvas shows it: nobody else hears of it before it stands. */
interface Lifted {
  readonly session: StrokeSession
  /** The first one stays on the map. */
  readonly isCopy: boolean
  readonly hand: HouseInHand
  readonly building: Omit<BuildingOnMap, 'origin'>
  /** The ids of the things that are in the hand and not on the map: none of a copy. */
  readonly own: ReadonlySet<string>
  /** Its things, which are only out of sight. */
  readonly hidden: readonly Actor[]
  /** What the rest of the game needs, asked once: nobody changes it in between. */
  needed?: ReadonlySet<string>
  origin: TilePoint
}

/**
 * The house or the tree somebody marked with the select tool, and its way to another place: dragged by
 * mouse, finger or keys, or with "Move" and a tap. "Copy" and a tap lay a second one, and "Delete" takes it
 * away. It is off the map only from one move of the pointer to the next: whoever saves, undoes or edits in
 * between finds it where it stood. Lives in `TileEditorSystem`.
 */
export class HouseDrag {
  private marked: Marked | null = null
  private lifted: Lifted | null = null
  /** The tile of the house the pointer has, while it is dragged. */
  private grip: TilePoint | null = null
  /** The next tap says where it goes, or a copy of it. */
  private armed: 'move' | 'copy' | null = null
  private isLaying = false

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly hands: HouseHands,
  ) {}

  /** Whether it is dragged right now. */
  get isOpen(): boolean {
    return this.grip !== null
  }

  get isArmed(): boolean {
    return this.armed !== null
  }

  /** Where the marked one is seen: in its place, or where it is held. */
  get area(): PieceArea | null {
    const area = this.marked?.house.area
    return area ? { ...area, ...this.lifted?.origin } : null
  }

  /** Whether `tile` is under the frame of the marked one. */
  covers(tile: TilePoint): boolean {
    return !!this.marked && isInArea(this.marked.house.area, tile)
  }

  /** Mark what stands at a tile; `false` where that is no house and no tree, and then nothing is marked. */
  mark(scene: MapScene, at: TilePoint): boolean {
    const was = this.marked
    this.putDown()
    this.armed = null
    this.marked = this.find(scene, at)
    this.show()
    if (!was !== !this.marked) this.events.emit(EngineEvent.HOUSE_MARKED, { isMarked: !!this.marked })
    return !!this.marked
  }

  unmark(): void {
    this.drop()
    this.armed = null
    if (!this.marked) return
    this.marked = null
    this.hands.show(null)
    this.events.emit(EngineEvent.HOUSE_MARKED, { isMarked: false })
  }

  /** What the menu, a key or a button wants of the marked one; `false` where nothing comes of it: none is marked, or it has to stay. */
  ask(verb: HouseVerb): boolean {
    const { marked, armed } = this
    if (!marked || this.isOpen) return false
    this.armed = null
    this.putDown()
    // Of a copy that hangs on the pointer one means that one, and the first stays.
    const isGivenUp = armed !== null && (verb === 'leave' || (verb === 'delete' && armed === 'copy'))
    if (isGivenUp) return true
    if (verb === 'leave') this.unmark()
    else if (!this.mayMove(marked)) return false
    else if (verb === 'delete') this.remove(marked)
    else this.armed = verb
    return true
  }

  /** Take it at one of its tiles; `false` where it has to stay. */
  begin(at: TilePoint): boolean {
    const { marked } = this
    if (!marked || !this.mayMove(marked)) return false
    const { x, y } = marked.house.area
    this.armed = null
    this.putDown()
    this.grip = { x: at.x - x, y: at.y - y }
    this.reach(at)
    return true
  }

  reach(to: TilePoint | null): void {
    if (this.grip && to) this.holdOver(to, this.grip)
  }

  /** Where the tap would put it, while one is waited for; `null` with the pointer off the map. */
  point(to: TilePoint | null): void {
    if (!this.armed || !this.marked) return
    if (to) this.holdOver(to, this.marked.grip)
    else this.putDown()
  }

  /** The tap that was waited for. */
  tap(at: TilePoint): void {
    this.point(at)
    this.armed = null
    this.lay()
  }

  /** Let go: it stands there. */
  finish(): void {
    if (!this.grip) return
    this.grip = null
    this.lay()
  }

  /** The drag is given up; says whether there was one. */
  drop(): boolean {
    const wasOpen = this.isOpen
    this.grip = null
    this.putDown()
    return wasOpen
  }

  /** Something changed on the map, whoever did it. In a hand it has to be the very same house, else one that stands there. */
  mapChanged(): void {
    const { marked, lifted, isLaying } = this
    if (!marked || lifted || isLaying) return
    const now = this.find(marked.scene, tappedTile(marked))
    const isBusy = this.isOpen || this.isArmed
    if (now && (isBusy ? now.look === marked.look : isSameArea(now.house.area, marked.house.area))) {
      this.marked = { ...now, strangers: marked.strangers }
      return
    }
    if (this.isOpen) this.hands.spent()
    this.unmark()
  }

  private show(): void {
    this.hands.show(this.marked && { area: this.marked.house.area })
  }

  private mayMove({ scene, house }: Marked): boolean {
    const map = scene.mapResource
    if (map && !isPartlyClosed(map, house)) return true
    this.events.emit(EngineEvent.HOUSE_STAYS, {})
    return false
  }

  private find(scene: MapScene, at: TilePoint): Marked | null {
    const on = this.houseMap(scene)
    // One that is locked is marked as well, and says at the drag why it stays.
    const house = on && houseAt(on, at, { andLocked: true })
    if (!on || !house) return null
    const { area, cells, above } = house
    const look = JSON.stringify([area, cells, thingsOfHouse(on.map, { area, above })])
    return { scene, house, look, grip: { x: at.x - area.x, y: at.y - area.y } }
  }

  private houseMap(scene: MapScene, session?: StrokeSession): HouseMap | null {
    const map = scene.mapResource
    if (!map?.mapData) return null
    return {
      map,
      buildingsOf: buildingsKnown(map, this.events),
      write: (cells) => {
        const [first] = cells
        if (first) session?.apply(new PaintCellsCommand({ layerId: first.layerId, cells: [...cells] }))
      },
      // It had its roof here already.
      bringRoof: () => {},
    }
  }

  /** The house with its tile `grip` at `to`, or as near as it is whole on the map. */
  private holdOver(to: TilePoint, grip: TilePoint): void {
    const { marked } = this
    const map = marked?.scene.mapResource
    if (!marked || !map) return
    const { area } = marked.house
    const origin = onMap({ x: to.x - grip.x, y: to.y - grip.y }, area, boundsOf(map.mapData))
    // There it would only hide the first one, and seem to take it away.
    if (this.armed === 'copy' && origin.x === area.x && origin.y === area.y) {
      this.putDown()
      return
    }
    const before = this.lifted
    if (before && before.origin.x === origin.x && before.origin.y === origin.y) return
    this.lifted ??= this.lift(marked, origin)
    if (!this.lifted) return
    this.lifted.origin = origin
    this.draw(marked, this.lifted)
  }

  private draw({ scene, house }: Marked, lifted: Lifted): void {
    const { hand, building, origin, own, isCopy } = lifted
    const goes = this.goesWith(scene, lifted)
    const away = new Set([...own, ...goes.things.map(({ id }) => id)])
    const place = lookAtPlace(scene.mapResource, scene.entityLibrary ?? [], { ...building, origin }, away)
    let words: readonly string[] = []
    const gone = place.gone.map(({ sprite: { spriteSetId, spriteId } }) => ({ spriteSetId, spriteId }))
    this.events.emit(EngineEvent.HOUSE_ROOM_WANTED, { gone, doors: goes.doors, use: (known) => (words = known) })
    const { columns, rows } = house.area
    this.hands.show({
      area: { ...origin, columns, rows },
      held: { ...place, ...(isCopy ? {} : { from: house.area }), stamp: hand.stamp, words },
    })
  }

  /** Ask while the house is in the hand, and the place as it is. */
  private goesWith(scene: MapScene, lifted: Lifted): GoesWithHouses {
    const { building, origin, own } = lifted
    const map = scene.mapResource
    const on = { map, buildingsOf: buildingsKnown(map, this.events) }
    const needed = () => (lifted.needed ??= thingsNeeded(this.events))
    return goesWithHouses(on, scene.entityLibrary ?? [], { ...building, origin }, needed, own)
  }

  private sessionFor({ scene, house }: Marked, verb: 'erase' | 'move' | 'stamp'): StrokeSession | null {
    const map = scene.mapResource
    const layerId = house.cells[0]?.layerId
    const editor = map && layerId !== undefined ? editorOfLayer(map, layerId) : undefined
    return editor && layerId !== undefined ? new StrokeSession(scene, editor, layerId, { verb }) : null
  }

  private lift(marked: Marked, origin: TilePoint): Lifted | null {
    const { scene, house, strangers } = marked
    const isCopy = this.armed === 'copy'
    const session = this.sessionFor(marked, isCopy ? 'stamp' : 'move')
    // Without a session nothing is written: a copy is only looked at.
    const on = this.houseMap(scene, isCopy ? undefined : (session ?? undefined))
    if (!session || !on) return null
    const taken = takeHouse(on, house, strangers)
    const hand = isCopy ? withPartsOnly(on.map, scene.entityLibrary ?? [], house, taken) : taken
    const own = new Set(isCopy ? [] : hand.things.map(({ id }) => id))
    const doorway = doorwayOf(house, hand.things, scene.entityLibrary ?? [])
    const hidden = [...own].flatMap((id) => {
      const actor = findPlacementActor(scene, id)
      return actor?.graphics.isVisible ? [actor] : []
    })
    for (const { graphics } of hidden) graphics.isVisible = false
    setOpenStroke(scene, { finish: (goOn) => this.interrupt(goOn), under: (change) => this.changeUnder(change) })
    const building = { stamp: { ...hand.stamp, ...(doorway ? { doorway } : {}) } }
    return { session, isCopy, hand, own, hidden, origin, building }
  }

  /** It stands where it stood, as if nobody had taken it. */
  private putDown(): void {
    if (!this.lifted) return
    this.release()?.session.revert()
    this.show()
  }

  private release(): Lifted | null {
    const { lifted, marked } = this
    this.lifted = null
    if (marked) setOpenStroke(marked.scene, null)
    for (const { graphics } of lifted?.hidden ?? []) graphics.isVisible = true
    return lifted
  }

  /** Somebody saves, or acts on the map. With `goOn` the next move of the pointer takes it up again. */
  private interrupt(goOn: boolean): void {
    this.putDown()
    if (goOn || !this.isOpen) return
    this.grip = null
    this.hands.spent()
  }

  /** A friend changes something: below the house, or the house itself, and then it is not in this hand any more. */
  private changeUnder(change: () => void): void {
    const { lifted } = this
    this.putDown()
    change()
    this.mapChanged()
    if (!this.marked || !lifted) return
    this.lifted = this.lift(this.marked, lifted.origin)
    if (this.lifted) this.draw(this.marked, this.lifted)
  }

  private lay(): void {
    const { marked, lifted } = this
    if (!marked || !lifted) return
    const { scene, house } = marked
    const map = scene.mapResource.mapData
    const { area, above } = house
    const on = this.houseMap(scene, lifted.session)
    if (!on || (lifted.origin.x === area.x && lifted.origin.y === area.y)) {
      this.putDown()
      return
    }

    const library = scene.entityLibrary ?? []
    const goes = this.goesWith(scene, lifted)
    const laid = layHouse(on, lifted.hand, lifted.origin, library)
    const { to: zones, along } = withZonesMoved(map, map, area, laid.area, lifted.isCopy ? 'copy' : 'move')
    const gone = new Set(goes.zones.filter(({ id }) => !along.some((zone) => zone.id === id)).map(({ id }) => id))
    const { x, y } = laid.area
    const things: ObjectPlacement[] = []
    const step = this.commit(
      scene,
      lifted.session,
      { things: goes.things, zones: zones.filter(({ id }) => !gone.has(id)) },
      (run) => {
        const commands = lifted.isCopy
          ? thingCommands(scene, fitPiece(map, lifted.hand.stamp.piece).things, { x, y })
          : laid.things.flatMap((placement) => {
              const replaced = map.objectPlacements?.find(({ id }) => id === placement.id)
              return replaced ? [new PlaceObjectCommand({ placement, replaced })] : []
            })
        for (const command of commands) run(command)
        things.push(...commands.map(({ payload }) => payload.placement))
        const own = new Set(things.map(({ id }) => id))
        for (const { placement, to } of whoStepsAside(on.map, library, { ...lifted.building, origin: { x, y } }, own)) {
          run(new PlaceObjectCommand({ placement: { ...placement, tileX: to.x, tileY: to.y }, replaced: placement }))
        }
      },
    )
    if (!step) return
    if (lifted.isCopy) this.events.emit(EngineEvent.HOUSE_COPIED, { things })
    else {
      const way = { mapId: map.id, from: { area, above }, to: { mapId: map.id, x, y }, things: lifted.hand.things }
      this.events.emit(EngineEvent.HOUSE_MOVED, { step, way })
    }
    this.mark(scene, { x: x + marked.grip.x, y: y + marked.grip.y })
    const own = new Set(things.map(({ id }) => id))
    const inside = thingsOfHouse(on.map, { area: laid.area, above }).map(({ id }) => id)
    if (this.marked) this.marked = { ...this.marked, strangers: new Set(inside.filter((id) => !own.has(id))) }
  }

  /** It goes, with what is a part of it, and the ground closes. */
  private remove(marked: Marked): void {
    const { scene, house, strangers } = marked
    const session = this.sessionFor(marked, 'erase')
    const on = session && this.houseMap(scene, session)
    if (!on) return
    const needed = () => thingsNeeded(this.events)
    const goes = partsOfHouses(on.map, scene.entityLibrary ?? [], [house], needed, strangers)
    takeHouse(on, house, strangers)
    const zones = (on.map.mapData.zones ?? []).filter((zone) => !goes.zones.includes(zone))
    if (!this.commit(scene, session, { things: goes.things, zones })) return
    this.unmark()
    this.events.emit(EngineEvent.HOUSE_DELETED, { house, doors: goes.doors })
  }

  /**
   * What `session` did to the tiles, without these `things` and with these `zones`, and then the `rest`, as one step, which
   * is the answer. `null` when nothing changed, or an area cannot change now: then all is as it was.
   */
  private commit(
    scene: MapScene,
    session: StrokeSession,
    { things, zones }: { readonly things: readonly ObjectPlacement[]; readonly zones: readonly ZoneData[] },
    rest: (run: (command: Command) => void) => void = () => {},
  ): Command | null {
    const map = scene.mapResource.mapData
    const steps = zoneSteps(map.zones ?? [], zones)
    const first = steps[0]?.(map)
    if (first && !mayEditNow(scene, first)) {
      this.release()
      session.revert()
      this.show()
      this.events.emit(EngineEvent.EDIT_WAITS, { kind: first.kind })
      return null
    }
    const tiles = session.toCommand()
    this.release()
    if (!tiles) {
      this.show()
      return null
    }
    this.isLaying = true
    const run = (command: Command | null) => command && this.hands.execute(scene, command, tiles)
    this.hands.execute(scene, tiles)
    for (const placement of things) run(new RemoveObjectCommand({ placement }))
    rest(run)
    for (const step of steps) run(step(map))
    this.isLaying = false
    return tiles
  }
}

/** The tile that was tapped. */
const tappedTile = ({ house: { area }, grip }: Marked): TilePoint => ({ x: area.x + grip.x, y: area.y + grip.y })

const isSameArea = (a: PieceArea, b: PieceArea): boolean =>
  a.x === b.x && a.y === b.y && a.columns === b.columns && a.rows === b.rows
