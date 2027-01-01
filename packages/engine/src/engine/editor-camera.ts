import { Color, type Engine as ExcaliburEngine, Vector } from 'excalibur'
import type { Command } from '../commands/index.ts'
import { MapCursorComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { CameraGlide } from '../services/camera-glide.ts'
import { flashTiles } from '../services/edit-flash.ts'
import { markFound } from '../services/found-mark.ts'
import { type CameraView, revealEdit } from '../services/history-reveal.ts'
import { boundsOf, mapPixelRect, nearestInBounds } from '../services/map-bounds.ts'
import { keepMapInReach } from '../services/map-in-reach.ts'
import { placementTileCentre } from '../services/placement-geometry.ts'
import { type Point2, tileToWorldCenter } from '../services/tile-geometry.ts'
import { findTileMapForLayer } from '../services/tile-paint.service.ts'
import {
  EMPTY_VIEWPORT_INSET,
  insetCameraTarget,
  normalizeViewportInset,
  openingTarget,
  scrollAlong,
  uncoveredView,
  uncoverTarget,
  type ViewportInset,
} from '../services/viewport-inset.ts'
import { EngineEvent, type MapCursorAsk } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { wholeMapZoom } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { type AtBorder, borderOutOf, stepToBorder, WheelToBorder } from '../utils/zoom-border.ts'
import { clampZoom, openingZoom, type ZoomRange } from '../utils/zoom.ts'

/** A spot of the map in px of it, how large to show it, and where on the canvas. */
export interface CanvasSpot {
  readonly x: number
  readonly y: number
  readonly zoom: number
  readonly at: Point2
}

/** A host with a page around the map, where zooming out leads. */
export interface WayOut {
  /** Whether one may go there now; else the zoom goes on as if there were no such page. */
  mayLeave(): boolean
  /** The hand came to the border, or over it. */
  came(at: Exclude<AtBorder, null>): void
}

const ZOOM_RANGE: ZoomRange = { min: EDITOR_CONSTANTS.MIN_ZOOM, max: EDITOR_CONSTANTS.MAX_ZOOM }

/** Empty border per side, as a fraction of the view, that {@link EditorCamera.frameMap} leaves around the map. */
const FRAME_MARGIN = 0.1

/**
 * Where the camera of the editor looks. Everything here aims at the part of
 * the canvas the host's chrome leaves free. The zoom and pan of the hand are
 * `CameraControlSystem`'s, the camera of a run is `PlayCamera`'s.
 */
export class EditorCamera {
  /** Canvas edges the host's chrome covers, see {@link setInset}. */
  private inset: ViewportInset = EMPTY_VIEWPORT_INSET

  private glide: CameraGlide | null = null

  private wayOut: WayOut | null = null

  private readonly wheel = new WheelToBorder(ZOOM_RANGE, -1)

  constructor(
    private readonly excalibur: Pick<ExcaliburEngine, 'screen'>,
    private readonly activeScene: () => MapScene | null,
    /** Whoever plays has a zoom of their own, and no page around it. */
    private readonly isPlayedHere: () => boolean = () => false,
  ) {}

  setWayOut(way: WayOut | null): void {
    this.wayOut = way
  }

  /** The zoom beyond which one leaves the open map, `null` while zooming out leads nowhere. */
  borderOut(): number | null {
    const mapData = this.activeScene()?.mapResource.mapData
    if (!mapData || !this.wayOut?.mayLeave() || this.isPlayedHere()) return null
    const { width, height } = this.excalibur.screen.resolution
    return borderOutOf(mapPixelRect(mapData), { width, height: height - this.inset.top - this.inset.bottom })
  }

  /** The zoom after `notches` more of the wheel, which stops where the map ends. */
  byWheel(zoom: number, notches: number): number {
    const step = this.wheel.turned(zoom, notches, this.borderOut(), performance.now())
    if (step.at) this.wayOut?.came(step.at)
    return step.zoom
  }

  /** The turn of the wheel that led to this map goes on, and is not meant for it. */
  swallowWheel(): void {
    this.wheel.swallow(1)
  }

  /** So many steps nearer, or farther below 0; `held` is a key that repeats itself. The middle stays. */
  stepZoom(steps: number, held: boolean): void {
    const camera = this.activeScene()?.camera
    if (!camera) return
    const step = stepToBorder(camera.zoom, { steps, held }, ZOOM_RANGE, this.borderOut(), -1)
    camera.zoom = step.zoom
    if (step.at) this.wayOut?.came(step.at)
  }

  /**
   * Lead somebody to a thing of the open map: it is marked for a moment, and the
   * camera goes there if it is out of sight, with nothing beside the map that
   * need not be seen. `false` when there is no such thing.
   */
  goTo(placementId: string, reducedMotion: boolean, durationMs = 400): boolean {
    const scene = this.activeScene()
    const mapData = scene?.mapResource.mapData
    const centre = scene && placementTileCentre(mapData, placementId)
    if (!scene || !mapData || !centre) return false
    const { camera } = scene
    const size = { width: mapData.tileWidth, height: mapData.tileHeight }
    if (uncoverTarget(centre, size, this.view(scene))) {
      const to = this.aimAt(centre)
      const pos = new Vector(to.x, to.y)
      if (reducedMotion) camera.pos = pos
      // Rejected while the camera follows an actor; then it stays there.
      else camera.move(pos, durationMs).catch(() => {})
    }
    markFound(scene, placementId, reducedMotion)
    return true
  }

  /**
   * Point at the tiles of a sheet: the camera goes to the first if it is out of
   * sight, and all of them are outlined for a moment. Returns the layer of the first, `null` when
   * none lies on the open map.
   */
  showTilesOf(spriteSetId: string, reducedMotion: boolean): string | null {
    const scene = this.activeScene()
    const tiles = scene?.mapResource.tilesOf(spriteSetId) ?? []
    const [first] = tiles
    const target = scene && first && findTileMapForLayer(scene, first.layerId)
    if (!target) return null
    const { tileMap } = target
    const { x, y } = tileToWorldCenter(tileMap.pos, tileMap.tileWidth, tileMap.tileHeight, first.tileX, first.tileY)
    const { camera } = scene
    const aim = uncoverTarget({ x, y }, { width: tileMap.tileWidth, height: tileMap.tileHeight }, this.view(scene))
    if (aim) camera.pos = new Vector(aim.x, aim.y)
    const colour = Color.fromHex(EDITOR_CONSTANTS.HOVER_OBJECT_BORDER_COLOR)
    flashTiles(scene, tileMap, tiles, colour, reducedMotion, 5000)
    return first.layerId
  }

  /**
   * Look at a placement of the map that just opened, at once: a small map as
   * large as it fits ({@link openingZoom}), and no row of it behind the chrome.
   * `false` when there is no such thing.
   */
  openAt(placementId: string): boolean {
    const scene = this.activeScene()
    const mapData = scene?.mapResource.mapData
    const centre = scene && placementTileCentre(mapData, placementId)
    if (!scene || !mapData || !centre) return false
    const { width, height } = this.excalibur.screen.resolution
    const room = { width, height: height - this.inset.top - this.inset.bottom }
    scene.camera.zoom = openingZoom(room, mapPixelRect(mapData))
    const { x, y } = this.aimAt(centre)
    scene.camera.pos = new Vector(x, y)
    return true
  }

  /**
   * Show a spot of the map that just opened, in px of the map, as large as asked
   * and `at` this place of the canvas, so that it does not move for somebody who
   * saw it there on another page. Where that shows more beside the map than there
   * has to be, the camera glides away from it, once nothing `covers` the map any more: under a page
   * that still fades away one would see it twice. `false` without a map.
   */
  openAtSpot(spot: CanvasSpot, reducedMotion: boolean, covers?: () => boolean): boolean {
    const scene = this.activeScene()
    if (!scene || !this.lookAtSpot(spot)) return false
    const { camera } = scene
    const { left, top, ...seen } = uncoveredView(this.view(scene))
    const to = this.aimAt({ x: left + seen.width / 2, y: top + seen.height / 2 })
    if (reducedMotion) camera.pos = new Vector(to.x, to.y)
    else this.glide = new CameraGlide(camera, to, covers)
    return true
  }

  /** The same without the glide, for a map that is drawn before it is shown. */
  lookAtSpot({ x, y, zoom, at }: CanvasSpot): boolean {
    const scene = this.activeScene()
    if (!scene?.mapResource.mapData) return false
    const { camera } = scene
    const { width, height } = this.excalibur.screen.resolution
    camera.zoom = clampZoom(zoom, ZOOM_RANGE)
    camera.pos = new Vector(x - (at.x - width / 2) / camera.zoom, y - (at.y - height / 2) / camera.zoom)
    return true
  }

  /** Where the camera looks at a point of the map from, with as little beside the map or behind the chrome as can be. */
  aimAt(point: { x: number; y: number }): { x: number; y: number } {
    const scene = this.activeScene()
    const mapData = scene?.mapResource.mapData
    if (!scene || !mapData) return point
    return openingTarget(point, mapPixelRect(mapData), this.view(scene))
  }

  /**
   * Move the camera so a placement is not behind the chrome {@link setInset}
   * declared; at once, and only if it is. Returns what puts the camera back, which
   * it does unless the person has moved or zoomed the map since. `null` when
   * nothing moved.
   */
  uncover(placementId: string): (() => void) | null {
    const scene = this.activeScene()
    const mapData = scene?.mapResource.mapData
    const centre = scene && placementTileCentre(mapData, placementId)
    if (!scene || !mapData || !centre) return null
    const { camera } = scene
    const target = uncoverTarget(centre, { width: mapData.tileWidth, height: mapData.tileHeight }, this.view(scene))
    if (!target) return null
    const { x, y } = camera.pos
    const { zoom } = camera
    camera.pos = new Vector(target.x, target.y)
    return () => {
      const untouched = camera.zoom === zoom && camera.pos.x === target.x && camera.pos.y === target.y
      if (untouched) camera.pos = new Vector(x, y)
    }
  }

  /**
   * A key for the tile cursor of the open map: `step` moves it, `press` is a tap
   * with the tool in the hand, a `held` step is a drag of the mouse until
   * `let-go`. The view goes along. The answer is the tile it is on, `null` while
   * it is hidden or nothing is edited.
   */
  moveCursor(key: MapCursorAsk): { x: number; y: number } | null {
    const scene = this.activeScene()
    const mapData = scene?.mapResource.mapData
    if (!scene || !mapData) return null
    const { camera } = scene
    const view = uncoveredView(this.view(scene))
    const isPlain = key.kind === 'let-go' || key.kind === 'hide'
    scene.mapEvents.emit(EngineEvent.MAP_CURSOR_KEY, isPlain ? key : { ...key, view })
    const cursor = SessionState.get(scene, MapCursorComponent)
    if (!cursor?.shown) return null
    const { x, y } = cursor
    if (!isPlain) {
      // One sees the tiles beside it as well, but nothing beside the map for them.
      const from = nearestInBounds(mapData, x - 1, y - 1)
      const to = nearestInBounds(mapData, x + 1, y + 1)
      const around = { columns: to.x - from.x + 1, rows: to.y - from.y + 1, origin: from }
      const { tileWidth, tileHeight } = mapData
      // As it is now: for a house the keys hold, the view has gone along already.
      const seen = uncoveredView(this.view(scene))
      const by = scrollAlong(mapPixelRect({ ...around, tileWidth, tileHeight }), seen)
      if (by.x || by.y) camera.pos = new Vector(camera.pos.x + by.x, camera.pos.y + by.y)
    }
    return { x, y }
  }

  /** Point at what `command` changed on the active map, see {@link revealEdit}. */
  showStep(command: Command, reducedMotion: boolean): void {
    const scene = this.activeScene()
    if (scene) revealEdit(scene, command, { ...this.view(scene), reducedMotion })
  }

  /**
   * Frame the active map: centre the camera on it and zoom so the whole
   * map fits with a margin. A map opened for the first time (a new game)
   * would otherwise sit at 1x in a corner. Honours the viewport inset.
   *
   * @returns `false` when no map is active.
   */
  frameMap(): boolean {
    const scene = this.activeScene()
    const mapData = scene?.mapResource.mapData
    if (!scene || !mapData) return false
    const tw = mapData.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = mapData.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const map = mapPixelRect({ ...boundsOf(mapData), tileWidth: tw, tileHeight: th })
    const res = this.excalibur.screen.resolution
    const availH = Math.max(1, res.height - this.inset.bottom - this.inset.top)
    const fit = wholeMapZoom({ width: res.width, height: availH }, map, FRAME_MARGIN)
    const zoom = clampZoom(fit, ZOOM_RANGE)
    scene.camera.zoom = zoom
    const target = insetCameraTarget({ x: map.left + map.width / 2, y: map.top + map.height / 2 }, this.inset, zoom)
    scene.camera.pos = new Vector(target.x, target.y)
    return true
  }

  /** Look at the open map in its own size, from about here, with no more beside it than there has to be. */
  resetZoom(): void {
    const camera = this.activeScene()?.camera
    if (!camera) return
    camera.zoom = 1
    const { x, y } = this.aimAt(camera.pos)
    camera.pos = new Vector(x, y)
  }

  /** Before each frame: glide on, and see {@link keepMapInReach}. */
  beforeFrame(elapsedMs: number): void {
    this.wheel.arrived(performance.now())
    const scene = this.activeScene()
    if (scene && this.glide?.goOn(scene.camera, elapsedMs)) return
    this.glide = null
    const map = scene?.mapResource?.mapData
    if (scene && map) keepMapInReach(scene, map, this.inset)
  }

  /**
   * Declare which canvas edges host chrome currently covers, so the
   * camera aims at the centre of what is still visible — the phone
   * sheet at its Half detent sits over the lower third of the map.
   *
   * Host state, not map state: it is per-participant and must never
   * ride the op-log.
   */
  setInset(inset: Partial<ViewportInset> | null | undefined): void {
    this.inset = normalizeViewportInset(inset)
  }

  private view({ camera }: MapScene): CameraView {
    return { pos: camera.pos, zoom: camera.zoom, resolution: this.excalibur.screen.resolution, inset: this.inset }
  }
}
