import type { EventEmitter } from 'excalibur'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import { cellsNow } from '../commands/paint-tile.command.ts'
import type { Command } from '../commands/types.ts'
import type { BuildingInHand, BuildingStamp } from '../resource/building.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { buildingBetween, layBuilding, smallestBuildingAt } from '../services/lay-building.ts'
import { type Execute, type PieceArea, takePiece, type TilePoint } from '../services/map-piece.ts'
import { setOpenStroke } from '../services/open-stroke.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'

/** How big the corner is for a finger, from its middle, in screen px. */
const CORNER_REACH = 22

/** What is seen of a building while it is pulled, and its frame afterwards. */
export interface SeenBuilding {
  readonly area: PieceArea
  /** The corner that can be pulled. */
  readonly corner: TilePoint
  /** As it would be laid; absent while it stands on the map already. */
  readonly stamp?: BuildingStamp
}

export interface PullHands {
  execute(scene: MapScene, ...edit: Parameters<Execute>): void
  /** Draw it, or nothing with `null`. */
  show(seen: SeenBuilding | null): void
}

/** Two tiles of a building: the corner that stays and the one in the hand. */
interface Corners {
  readonly from: TilePoint
  readonly to: TilePoint
}

interface Pulled extends Corners {
  readonly scene: MapScene
  readonly building: BuildingInHand
}

interface Standing extends Pulled {
  /** The step that laid it. */
  readonly step: Command
  readonly area: PieceArea
  /** What the map has now where it was laid, as one text. */
  look(): string
  readonly left: string
}

/**
 * A building that is pulled as big as somebody wants it. Let go, it stands, and
 * its corner stays in reach for whoever let go a tile too early: as long as
 * nothing else is done, pulling it changes the same building. That takes the
 * step back first, so there is one step and one undo, however often. Lives in
 * `TileEditorSystem`, like its stroke.
 */
export class BuildingPull {
  private pulled: Pulled | null = null
  private standing: Standing | null = null
  /** What stood there before its corner was taken, to be put back where the pull is given up. */
  private before: Pulled | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly hands: PullHands,
  ) {}

  /** Whether one is being pulled right now. */
  get isOpen(): boolean {
    return this.pulled !== null
  }

  /** Whether `tile` is under the frame of the one that stands. */
  covers({ x, y }: TilePoint): boolean {
    const area = this.standing?.area
    return !!area && x >= area.x && y >= area.y && x < area.x + area.columns && y < area.y + area.rows
  }

  /** Whether the corner of the one that stands is at `world`, a point of it in px. */
  isCornerAt(world: TilePoint): boolean {
    const { standing } = this
    const map = standing?.scene.mapResource?.mapData
    if (!standing || !map) return false
    const corner = cornerPoint(standing.area, standing)
    const reach = CORNER_REACH / standing.scene.camera.zoom
    return Math.hypot(world.x - corner.x * map.tileWidth, world.y - corner.y * map.tileHeight) <= reach
  }

  /** The tile of that corner, for the keys. */
  isCornerTile({ x, y }: TilePoint): boolean {
    const { standing } = this
    if (!standing) return false
    const corner = cornerTile(standing.area, standing)
    return corner.x === x && corner.y === y
  }

  begin(scene: MapScene, building: BuildingInHand, at: TilePoint): void {
    this.end()
    this.pull({ scene, building, from: at, to: at })
  }

  /** A friend did something: a building they have worked on stays as it is now, or pulling it would take their work. */
  friendDid(): void {
    if (this.standing && this.standing.look() !== this.standing.left) this.end()
  }

  /** Take the corner of the one that stands; `false` where its step is no longer the newest, or cannot be taken back whole. */
  beginAgain(): boolean {
    const { standing } = this
    this.end()
    if (!standing || !this.takeBack(standing.step)) return false
    const { scene, building, from, area } = standing
    this.before = { scene, building, from, to: standing.to }
    this.pull({ scene, building, from, to: cornerTile(area, standing) })
    return true
  }

  reach(to: TilePoint | null): void {
    const { pulled } = this
    if (!pulled || !to || (to.x === pulled.to.x && to.y === pulled.to.y)) return
    this.pulled = { ...pulled, to }
    this.draw(this.pulled)
  }

  /** Let go: it stands there. */
  finish(): void {
    const { pulled } = this
    this.close()
    if (pulled) this.lay(pulled)
  }

  /** The pull is given up: what stood there before stands again. */
  drop(): void {
    const { pulled, before } = this
    this.close()
    if (pulled && before) this.lay(before)
  }

  /** A tap: the smallest one. On the one that was just built it only says that this is done. */
  tap(scene: MapScene, building: BuildingInHand, at: TilePoint): void {
    const isOnIt = this.covers(at)
    this.end()
    const map = scene.mapResource?.mapData
    if (isOnIt || !map) return
    const { x, y, columns, rows } = smallestBuildingAt(building, at, map)
    this.lay({ scene, building, from: { x, y }, to: { x: x + columns - 1, y: y + rows - 1 } })
  }

  /** Something else is done: the building is what it is. */
  end(): void {
    if (!this.standing) return
    this.standing = null
    this.hands.show(null)
  }

  private pull(pulled: Pulled): void {
    this.pulled = pulled
    // Whoever acts in the middle of it, an undo or another tool, finds it built.
    setOpenStroke(pulled.scene, { finish: () => this.finish(), under: (change) => change() })
    this.draw(pulled)
  }

  private close(): void {
    if (!this.pulled) return
    setOpenStroke(this.pulled.scene, null)
    this.pulled = null
    this.before = null
    this.hands.show(null)
  }

  private draw({ scene, building, from, to }: Pulled): void {
    const map = scene.mapResource?.mapData
    if (!map) return
    const { area, stamp } = buildingBetween(building, from, to, map)
    this.hands.show({ area, stamp, corner: cornerPoint(area, { from, to }) })
  }

  private lay(pulled: Pulled): void {
    const { scene, building, from, to } = pulled
    const bounds = scene.mapResource?.mapData
    if (!bounds) return
    const { area, stamp } = buildingBetween(building, from, to, bounds)
    const commands: Command[] = []
    const step = layBuilding({ scene, stamp, origin: area, bounds, events: this.events }, (command, partOf) => {
      commands.push(command)
      this.hands.execute(scene, command, partOf)
    })
    if (!step) return
    // Also beside the walls, where a tree went as a whole and a start was moved to.
    const moved = new Set(
      commands.flatMap((one) => (one instanceof PlaceObjectCommand ? one.payload.placement.id : [])),
    )
    const look = () => {
      const things = bounds.objectPlacements?.filter(({ id }) => moved.has(id))
      return JSON.stringify([takePiece(scene, area), commands.map((command) => cellsNow(scene, command)), things])
    }
    this.standing = { ...pulled, step, area, look, left: look() }
    this.hands.show({ area, corner: cornerPoint(area, pulled) })
  }

  private takeBack(step: Command): boolean {
    let isBack = false
    this.events.emit(EngineEvent.STEP_BACK_WANTED, {
      command: step,
      done: () => {
        isBack = true
      },
    })
    return isBack
  }
}

const isLeft = ({ from, to }: Corners) => to.x < from.x
const isUp = ({ from, to }: Corners) => to.y < from.y

/** The corner that is pulled as a point between the tiles. */
function cornerPoint({ x, y, columns, rows }: PieceArea, corners: Corners): TilePoint {
  return { x: isLeft(corners) ? x : x + columns, y: isUp(corners) ? y : y + rows }
}

function cornerTile({ x, y, columns, rows }: PieceArea, corners: Corners): TilePoint {
  return { x: isLeft(corners) ? x : x + columns - 1, y: isUp(corners) ? y : y + rows - 1 }
}
