import { type EventEmitter, vec } from 'excalibur'
import type { Command } from '../commands/index.ts'
import { ActiveTerrainComponent, ActiveTileComponent, ActiveZoneComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { isBrushTool } from '../services/drag-router.ts'
import { type OpenStroke, setOpenStroke } from '../services/open-stroke.ts'
import { PieceRow } from '../services/piece-row.ts'
import { BRUSH_SAMPLE_STEP, strokeSamples } from '../services/stroke-samples.ts'
import { StrokeSession } from '../services/stroke-session.ts'
import { pieceInHand } from '../services/tall-piece.ts'
import { activeLayerId, activeTileMap, activeTool, type TileHit, tileUnder } from '../services/tile-hit.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileToolHands, TileTools } from './tile-tools.ts'
import type { ZoneEditing } from './zone-editing.ts'

interface CanvasPoint {
  readonly x: number
  readonly y: number
}

/** What a stroke keeps between two moves of the pointer, beside the paint itself. */
interface StrokeDrag {
  readonly scene: MapScene
  /** What it paints with, see `brushKey`. Anything else ends it. */
  readonly brush: string
  /** The layer it paints, or `null` when it draws a zone: {@link ZoneEditing} has that stroke. */
  readonly layerId: string | null
  /** How far apart its samples are in SCREEN px, see `sampleStep`. */
  readonly step: number
  /** Where the previous sample ended, so the next move walks from there. */
  last: CanvasPoint
  /** The paint. `null` until the first sample lands on a tile: a drag may begin beside the map. */
  session: StrokeSession | null
  /** The first thing the eraser met. */
  thingId: string | null
  /** The trees the stroke plants, with a tall picture in the hand. */
  readonly row: PieceRow | null
}

export interface StrokeHands extends Pick<TileToolHands, 'execute' | 'thingAt'> {
  /** The stroke ended before the finger lifted, which from here on does nothing. */
  spent(): void
}

/**
 * The stroke of a pencil or an eraser, or of a tool on a zone, from the press
 * to the release. The canvas shows it at once; it becomes ONE command and one
 * step on release, so undo and friends see nothing of it before. Lives in
 * `TileEditorSystem` for one gesture.
 */
export class BrushStroke {
  private drag: StrokeDrag | null = null

  /** What others may do with an open stroke, see `open-stroke.ts`. */
  private readonly opened: OpenStroke = {
    finish: (goOn) => this.finish(goOn),
    under: (change) => this.changeUnder(change),
  }

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly zones: ZoneEditing,
    private readonly tools: TileTools,
    private readonly hands: StrokeHands,
  ) {}

  get isOpen(): boolean {
    return this.drag !== null
  }

  /**
   * Begin at the place of the press and paint there: no tap is told of a drag,
   * so the tile the finger went down on would be left out. The keys give the
   * tile itself as `hits`.
   */
  open(scene: MapScene, from: CanvasPoint, hits: readonly TileHit[] = hitsUnder(scene, [from])): void {
    const onZones = this.zones.active
    if (onZones) this.zones.openStroke(activeTool(scene))
    this.drag = {
      scene,
      brush: brushKey(scene),
      layerId: onZones ? null : activeLayerId(scene),
      step: sampleStep(scene),
      last: { x: from.x, y: from.y },
      session: null,
      thingId: null,
      row: this.newRow(scene),
    }
    setOpenStroke(scene, this.opened)
    this.paint(hits)
  }

  private newRow(scene: MapScene): PieceRow | null {
    const stamp = activeTool(scene) === 'pencil' ? pieceInHand(scene) : null
    const { events } = this
    return stamp && new PieceRow((origin) => ({ scene, stamp, origin, bounds: scene.mapResource?.mapData, events }))
  }

  /** Paint all the pointer crossed since the last move: a fast flick tells of few places. */
  extend(to: CanvasPoint): void {
    const { drag } = this
    if (!drag) return
    this.paint(hitsUnder(drag.scene, strokeSamples(drag.last, to, drag.step)))
    drag.last = { x: to.x, y: to.y }
  }

  paint(hits: readonly TileHit[]): void {
    const { drag } = this
    if (!drag) return
    // All of a move at once, because the zone stroke is drawn anew each time.
    if (drag.layerId === null) this.zones.extendStroke(hits.map(({ coords }) => coords))
    else for (const hit of hits) this.paintAt(drag, drag.layerId, hit)
  }

  /** The finger lifted: the whole stroke becomes one step. Hosts are told once, of the last tile. */
  commit(): void {
    const drag = this.end()
    this.zones.commitStroke()
    if (!drag?.session || !drag.layerId) return
    const drawn = drag.session.toCommand()
    const origin = drag.session.lastOrigin
    if (drawn) this.hands.execute(drag.scene, drawn)
    const lay = (part: Command, partOf?: Command) => this.hands.execute(drag.scene, part, partOf)
    const command = drag.row ? drag.row.layWaiting(lay, drawn) : drawn
    if (drag.thingId) this.events.emit(EngineEvent.THING_NOT_ERASED, { placementId: drag.thingId })
    if (command && origin) {
      this.events.emit(EngineEvent.TILE_PLACED, { coords: origin, tileId: 0, layerId: drag.layerId })
    }
  }

  /** The second finger landed: the preview goes back the way it came. */
  abandon(): void {
    this.end()?.session?.revert()
    this.zones.abandonStroke()
  }

  /** Something in the hand may be another now, whoever changed it: what is painted so far is a step. */
  brushChanged(): void {
    if (this.drag && this.drag.brush !== brushKey(this.drag.scene)) this.finish(false)
  }

  /** Forget the stroke, and hand out what it was. Before its command, so that the command does not find it open. */
  end(): StrokeDrag | null {
    const { drag } = this
    this.drag = null
    if (drag) setOpenStroke(drag.scene, null)
    return drag
  }

  private paintAt(drag: StrokeDrag, layerId: string, hit: TileHit): void {
    const { scene } = drag
    const tool = activeTool(scene)
    if (!isBrushTool(tool)) return
    if (!drag.session) {
      // The first tile names the step for all of it: "Paint water".
      const terrain = SessionState.get(scene, ActiveTerrainComponent)?.address
      const verb = tool === 'eraser' ? 'erase' : drag.row ? 'stamp' : 'paint'
      drag.session = new StrokeSession(scene, hit.editor, layerId, { verb, ...(terrain ? { terrain } : {}) })
    }
    if (!drag.session.claim(hit.coords.x, hit.coords.y)) return
    if (drag.row) {
      const tree = drag.row.reach(hit.coords)
      if (tree) drag.session.apply(tree)
      return
    }
    if (tool === 'eraser') drag.thingId ??= this.hands.thingAt(hit.coords)?.id ?? null
    const step = this.tools.brush(tool, { scene, hit, layerId })
    if (!step) return
    drag.session.apply(step.command)
    // A rub over the crown that goes on over the trunk is one rub over one tree.
    if (tool === 'eraser') drag.session.pass(step.command)
  }

  /** See {@link OpenStroke.finish}. */
  private finish(goOn: boolean): void {
    const { drag } = this
    if (!drag) return
    this.commit()
    if (!goOn) {
      this.hands.spent()
      return
    }
    if (drag.layerId === null) this.zones.openStroke(activeTool(drag.scene))
    this.drag = { ...drag, session: null, thingId: null }
    setOpenStroke(drag.scene, this.opened)
  }

  /** See {@link OpenStroke.under}. A zone stroke has not touched the map, so there is nothing to lift. */
  private changeUnder(change: () => void): void {
    const session = this.drag?.session
    if (!session) {
      change()
      return
    }
    if (session.under(change)) return
    this.end()
    this.hands.spent()
  }
}

/** What a stroke begun now would paint with, comparable. */
function brushKey(scene: MapScene): string {
  return JSON.stringify([
    activeTool(scene),
    activeLayerId(scene),
    SessionState.get(scene, ActiveTileComponent)?.stamp,
    SessionState.get(scene, ActiveTerrainComponent)?.address,
    SessionState.get(scene, ActiveZoneComponent)?.zoneId,
  ])
}

/**
 * Half a tile as it appears on screen, so that a sample never jumps a cell: far
 * out, where the broadest strokes are drawn, a tile is under 5 px wide. Read
 * once, since a second finger ends the stroke before it can zoom.
 */
function sampleStep(scene: MapScene): number {
  const tileMap = activeTileMap(scene)
  if (!tileMap) return BRUSH_SAMPLE_STEP
  const onScreen = Math.min(tileMap.tileWidth, tileMap.tileHeight) * (scene.camera.zoom || 1)
  return onScreen > 0 ? Math.max(1, onScreen / 2) : BRUSH_SAMPLE_STEP
}

/** The tiles under these points. One beside the map is left out and does not end the stroke. */
function hitsUnder(scene: MapScene, points: readonly CanvasPoint[]): TileHit[] {
  return points.flatMap(({ x, y }) => tileUnder(scene, vec(x, y)) ?? [])
}
