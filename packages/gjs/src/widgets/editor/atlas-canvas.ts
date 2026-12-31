import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'
import {
  type AtBorder,
  beyondBorder,
  borderInto,
  type GameProjectResource,
  notchesOf,
  PinchToBorder,
  stepToBorder,
  WheelToBorder,
} from '@pixelrpg/engine'
import type { SampleScene, SampleTeleport } from '../../__demo__/world-sample'
import { discard, signalsOf } from '../../utils/discard.ts'
import { pointIn } from '../../utils/point-in.ts'
import { returnFocusTo } from '../../utils/popup-by-key.ts'
import { onArrows, onMenuKey } from '../../utils/row-keys.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import type { PeerMarker } from '../common/peer-dots.ts'
import {
  type SceneRect,
  isTap,
  sceneGeometry,
  neighbourOf,
  scrollClearOfBottom,
  seenPart,
  survivingSelection,
} from './atlas-canvas.geometry.ts'
import Template from './atlas-canvas.blp'
import {
  ATLAS_OWN_SIZE,
  ATLAS_ZOOM_MAX,
  ATLAS_ZOOM_RANGE,
  boundsOf,
  clampAtlasZoom,
  drawnRects,
  fitZoom,
  HEADER,
  type MapSpot,
  restingZoom,
  type SeenMap,
  settled,
  spotLookedAt,
  startZoom,
  steppedZoom,
  surfaceAround,
  viewAround,
  viewOfAll,
  viewOfStart,
  viewWithSpot,
  withinReach,
  worldFitsViewport,
  zoomedView,
} from './atlas-camera.ts'
import { closeness, droppedAt, layMaps, namesWithRoom, newMapAt, savedCorner, steppedAside } from './atlas-layout.ts'
import type { ConnectionHit, DoorRef } from './map-connections.model.ts'
import { buildConnectionMenu, type ConnectionMenuFacts, buildMapContextMenu } from './map-menu.ts'
import { MapPreview } from './map-preview'
import { SceneCard } from './scene-card'
import { TeleportOverlay } from './teleport-overlay'

GObject.type_ensure(SceneCard.$gtype)
GObject.type_ensure(TeleportOverlay.$gtype)
GObject.type_ensure(MapPreview.$gtype)

/** Maps are drawn fine this far beyond the edge of the window, so that a slow drag never shows a coarse one. */
const SEEN_AHEAD = 96

/** The view is at rest when nothing moved it for so long. */
const REST_MS = 200

/** How long a card takes to come out from under a bar. */
const LIFT_MS = 200

/** How far (laid px) Shift and an arrow take a map. */
const ARROW_STEP = 8

/** How many smaller zooms {@link AtlasCanvas.fit} tries where the names reach over the edge. */
const FIT_PASSES = 3

/** What each of them is of the one before. */
const FIT_STEP = 0.92

/** How long a pinch takes to come to rest at whole px. */
const REST_ZOOM_MS = 150

/** The camera state a host persists and restores per project. */
export interface AtlasCamera {
  zoom: number
  /** The middle of the view among the saved places of the maps, so that it means the same in every window. */
  x: number
  y: number
}

/** What lies behind a map that fills the page, where zooming in leads. */
export interface MapWayIn {
  /** Whether one may go there now; else the zoom goes on as if there were nothing. */
  mayEnter(): boolean
  /** The hand came to the border of a map, or over it with the wheel, a key or a pinch. */
  came(at: Exclude<AtBorder, null>, mapId: string): void
}

/** A map one zooms towards, and the zoom beyond which one is in it. */
interface MapAhead {
  readonly id: string
  readonly border: number
}

/** How far before that border a map counts as {@link AtlasCanvas.mapAhead}. */
const AHEAD = 0.5

const now = () => GLib.get_monotonic_time() / 1000

/** What the camera shows by itself: the whole world, or the map the game starts on and what lies around it. */
type Frame = 'all' | 'start'

/**
 * Typed view of the signals {@link AtlasCanvas} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface AtlasCanvasSignals extends Adw.Bin.SignalSignatures {
  'scene-selected': (sceneId: string) => void
  'scene-drag-began': (sceneId: string) => void
  'scene-deselected': () => void
  'scene-opened': (sceneId: string) => void
  'scene-moved': (sceneId: string, x: number, y: number) => void
  'door-retargeted': (mapId: string, placementId: string, targetMapId: string, tileX: number, tileY: number) => void
  'camera-changed': () => void
  'world-changed': () => void
}

/**
 * Zoomable, scrollable atlas surface — the "World" home view.
 *
 * Composition:
 * - `Gtk.ScrolledWindow` provides pan via native scroll / drag.
 * - `Gtk.Fixed` holds the scene cards at absolute SURFACE coords.
 *   `.atlas-surface` CSS paints the dotted backdrop.
 * - `Gtk.Overlay` lays a {@link TeleportOverlay} over the cards so the
 *   bezier teleport connections render on top.
 *
 * ## The camera
 *
 * The maps are drawn closer together than their places are saved, at
 * their true sizes (`atlas-layout.ts`); this is worked out once per world.
 * The canvas draws them at `zoom` widget px per laid px (the OSD shows
 * `zoom * 100 %`). There is no `Gsk` child transform: each card is given
 * an explicit pixel size and its `MapPreview` paints the whole map scaled
 * into it, so titles stay crisp at a readable size and hit-testing needs
 * no inverse transform. The pure math lives in `atlas-camera.ts`; this
 * class only applies the numbers and reads the resulting card sizes back.
 *
 * The surface has room for the world and for what the window shows of it:
 * so a world smaller than the window sits in its middle without a scroll
 * range to drift in, and a card that is let go anywhere stays there.
 *
 * Selection: clicking a `SceneCard` updates the active id, emits
 * `scene-selected`, and dims unrelated teleports via the overlay.
 * Double-clicking (or pressing Enter on a focused card) emits
 * `scene-opened`, which the host handles to switch to the scene editor.
 *
 * Connections are drawn by the `TeleportOverlay` above the surface. It
 * takes no events of its own (`can_target = false`), so the canvas
 * feeds it what it cannot see — the pointer position, the visible
 * region, the zoom — and routes a press on one of its edge chips to
 * {@link focusScene}.
 */
export class AtlasCanvas extends Adw.Bin {
  declare _scroller: Gtk.ScrolledWindow
  declare _overlay: Gtk.Overlay
  declare _surface: Gtk.Fixed
  declare _teleports: TeleportOverlay

  private _scenes: SampleScene[] = []
  private _teleportData: SampleTeleport[] = []
  private _cards: Map<string, SceneCard> = new Map()
  private _selectedId: string | null = null
  private _startMapId: string | null = null
  /** Latest presence, re-applied to cards a rebuild just replaced. */
  private _peerMarkers: ReadonlyMap<string, readonly PeerMarker[]> = new Map()
  private _projectResource: GameProjectResource | null = null
  private _compact = false
  /** Widget px per laid px. */
  private _zoom = 1
  /** How many times closer the maps are drawn than they are saved. */
  private _closer = 1
  /** Where each map is drawn at a zoom of 1. */
  private _laid = new Map<string, SceneRect>()
  /** Drawn card BODY rects in surface coords, by scene id. */
  private _drawn = new Map<string, SceneRect>()
  /** Whole card rects (title included) in surface coords, by scene id. */
  private _drawnCards = new Map<string, SceneRect>()
  /** Each card's body inset from its own top-left (the title overhang). */
  private _offsets = new Map<string, { x: number; y: number }>()
  /** Where the point (0,0) of the laid maps lies on the surface. */
  private _origin = { x: 0, y: 0 }
  private _surfaceW = 0
  private _surfaceH = 0
  /** Px at the lower edge of the view that lie under buttons, see {@link bottomCover}. */
  private _bottomCover = 0
  /** Free px below the lowest card. */
  private _padBelow = 0
  /** Px at the bottom of the view that something floats over, see {@link bottomReserve}. */
  private _bottomReserve = 0
  /** What the surface is higher for it. */
  private _bottomRoom = 0
  /** The scroll that lifts a card clear of it. */
  private _lift: Adw.TimedAnimation | null = null
  /** Idle sources of deferred scroll writes — see `_queueScrollWrite`. */
  private _scrollIdles = new Set<number>()
  /** Idle sources of work waiting for an allocation pass to end. */
  private _layoutIdles = new Set<number>()
  /** Guards `_relayout` against the allocation it triggers itself. */
  private _relayouting = false
  /**
   * What the camera shows as long as nobody zoomed or scrolled away from it.
   * A framed camera follows the viewport: it is worked out anew when the
   * window resizes, instead of keeping a zoom for a different size.
   */
  private _frame: Frame | null = null
  /** The part of the surface the window showed last, before any resize. */
  private _seen: SceneRect = { x: 0, y: 0, w: 0, h: 0 }
  /** Guards `_applyFrame` against a notify raised from inside its own pass. */
  private _framing = false
  /** Backdrop-pan gesture on the scroller; created on first map, kept for life. */
  private _panGesture: Gtk.GestureDrag | null = null
  /** Pinch-to-zoom on the scroller; created on first map, kept for life. */
  private _zoomGesture: Gtk.GestureZoom | null = null
  /** Ctrl+scroll zoom on the scroller; created on first map, kept for life. */
  private _scrollController: Gtk.EventControllerScroll | null = null
  /** Pointer tracking on the surface, so a hovered line names itself. */
  private _motionController: Gtk.EventControllerMotion | null = null
  /**
   * Primary clicks on the surface, for the two things the overlay draws
   * into empty space: the edge chips of off-screen maps and the door
   * lines themselves.
   */
  private _chipGesture: Gtk.GestureClick | null = null
  /** Zoom captured when a pinch begins — the gesture reports a ratio. */
  private _pinchBase = 1
  /** Where the fingers of the pinch were last. */
  private _pinchAt: { x: number; y: number } | undefined
  /** The zoom coming to rest after a pinch. */
  private _resting: Adw.TimedAnimation | null = null
  private readonly _wheel = new WheelToBorder(ATLAS_ZOOM_RANGE, 1)
  private _pinch = new PinchToBorder(1, null, 1)
  /** What the pinch that is on came to; over the border it has nothing more to say. */
  private _pinchCame: AtBorder = null
  /** Where one zoomed last, in the viewport; `undefined` is its middle. */
  private _zoomedAt: { x: number; y: number } | undefined
  /** Whether the last zoom by hand was nearer. */
  private _isGoingIn = false
  /** Where zooming in leads, for a host that has the maps themselves. */
  wayIn: MapWayIn | null = null
  /** The map a double tap is opening, and where on it that was. */
  private _tapped: { sceneId: string; x: number; y: number } | null = null
  /** Scroll offsets captured at pan start, so the drag delta is absolute. */
  private _panStart = { h: 0, v: 0 }
  /** Whether the finger on the backdrop has gone no further than a tap does. */
  private _isTapSoFar = false
  /** What {@link moving} says, and the timer that ends it. */
  private _moving = false
  private _restTimer = 0
  /** Whether the current backdrop press began on empty surface (a tap candidate). */
  private _panOnBackdrop = false
  private _keyController: Gtk.EventControllerKey | null = null
  /**
   * The map context menu, shared by every card. A `Gtk.PopoverMenu` is
   * a `GtkNative`, so it takes no part in the overlay's layout and only
   * needs a parent to position against — one instance pointed at the
   * press position is enough. Parented lazily and taken off again in
   * `vfunc_unmap`, the same contract as `scene-editor.ts`'s placement
   * menu.
   */
  private _mapMenu: Gtk.PopoverMenu | null = null
  /**
   * The popover of a door line. A second instance rather than a second
   * model on {@link _mapMenu}: the two are pointed at different places
   * and the line's model is rebuilt per press, and swapping a model in
   * and out of one popover would make every press depend on which menu
   * was open last.
   */
  private _lineMenu: Gtk.PopoverMenu | null = null
  private _signals = new SignalScope()
  /** What the camera has to do as soon as the viewport has a size, in this order. */
  private _waiting: (() => void)[] = []
  /** Listens for that size, also before the canvas is mapped. */
  private _pending = new SignalScope()
  /**
   * Holds the re-apply of a scroll offset that the adjustment clamped
   * because its `upper` had not caught up with the new surface size yet.
   */
  private _scrollPending = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgAtlasCanvas',
        Template,
        InternalChildren: ['scroller', 'overlay', 'surface', 'teleports'],
        Properties: {
          'selected-id': GObject.ParamSpec.string(
            'selected-id',
            'Selected ID',
            'ID of the currently selected scene, or empty if none',
            GObject.ParamFlags.READWRITE,
            '',
          ),
          compact: GObject.ParamSpec.boolean(
            'compact',
            'Compact',
            'Phone-width layout: scene cards keep a larger minimum size for touch',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          moving: GObject.ParamSpec.boolean(
            'moving',
            'Moving',
            'Whether somebody pans, scrolls or pinches the view right now',
            GObject.ParamFlags.READABLE,
            false,
          ),
        },
        Signals: {
          // Fires on a **click-only** selection (no drag), and on a
          // long press / secondary click before the context menu
          // opens. Hosts treat this as the "user picked this map"
          // intent. See `scene-drag-began` for the drag-start sibling.
          'scene-selected': { param_types: [GObject.TYPE_STRING] },
          // Fires on `scene-drag-begin`. Same `(sceneId,)` payload as
          // `scene-selected`, kept separate so a host can tell a
          // deliberate pick from the selection a drag makes on the
          // way past — a drag must not trigger anything that covers
          // the canvas mid-move.
          'scene-drag-began': { param_types: [GObject.TYPE_STRING] },
          // A tap on empty backdrop or Escape dropped the selection.
          'scene-deselected': { param_types: [] },
          'scene-opened': { param_types: [GObject.TYPE_STRING] },
          'scene-moved': {
            param_types: [GObject.TYPE_STRING, GObject.TYPE_INT, GObject.TYPE_INT],
          },
          // A door was dragged from its handle onto a tile of another
          // card: `(mapId, placementId, targetMapId, tileX, tileY)`.
          // The canvas only reports the gesture — the host owns the
          // write, because pointing a door somewhere is a Command on
          // the door's own map and needs that map open.
          'door-retargeted': {
            param_types: [
              GObject.TYPE_STRING,
              GObject.TYPE_STRING,
              GObject.TYPE_STRING,
              GObject.TYPE_INT,
              GObject.TYPE_INT,
            ],
          },
          // The camera moved by an explicit operation (zoom, fit,
          // focus, restore) — the OSD pill re-reads the zoom level.
          // Plain scrolling does NOT emit this; the overview minimap
          // tracks the adjustments' own `value-changed` instead.
          'camera-changed': {},
          // Emitted whenever the surface geometry changes (world set,
          // card moved) so the overview minimap can re-read scene rects
          // + content size. No payload — consumers pull via getters.
          'world-changed': {},
        },
      },
      AtlasCanvas,
    )
  }

  declare connect: GObject.SignalMethods<this, AtlasCanvasSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, AtlasCanvasSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, AtlasCanvasSignals>['emit']

  /**
   * Populate the canvas from sample-world descriptors. Pass the loaded
   * `GameProjectResource` to render real `MapPreview`s in each card
   * instead of the synthetic mini-map placeholder.
   */
  setWorld(
    scenes: SampleScene[],
    teleports: SampleTeleport[],
    projectResource: GameProjectResource | null = null,
  ): void {
    // Kept for as long as a world is open: a map somebody moves must not make all the others move.
    const isOther = projectResource !== this._projectResource || !scenes.some(({ id }) => this._cards.has(id))
    if (isOther) this._closer = closeness(scenes)
    this._scenes = scenes
    this._teleportData = teleports
    this._projectResource = projectResource
    this._layMaps()
    const survivor = survivingSelection(
      this._selectedId ?? null,
      scenes.map((scene) => scene.id),
    )
    this._rebuildCards()
    // The rebuild hands out fresh cards, all of them unselected, so a
    // surviving selection has to be written through again — and one
    // whose scene the new world dropped has to go. Without this the
    // overlay kept the old scene's lines lit and the selection bar
    // named a map that had no card left.
    this._applySelection(survivor)
    this._relayout()
    if (this._frame === 'all') this._applyFrame('all')
    this.emit('world-changed')
  }

  /** Where every map is drawn, for the places they have now. */
  private _layMaps(): void {
    const rects = layMaps(this._scenes, this._closer)
    this._laid = new Map(this._scenes.map(({ id }, index) => [id, rects[index]]))
  }

  /** The laid rects of all maps but one. */
  private _othersThan(sceneId: string): SceneRect[] {
    return [...this._laid].flatMap(([id, rect]) => (id === sceneId ? [] : [rect]))
  }

  get selectedId(): string {
    return this._selectedId ?? ''
  }

  set selectedId(value: string) {
    const newId = value || null
    if (this._selectedId === newId) return
    this._applySelection(newId)
  }

  /**
   * Write a selection through to the cards and the connection overlay,
   * without the setter's dedupe: {@link setWorld} needs to re-apply an
   * UNCHANGED selection, because the card it belonged to no longer
   * exists after a rebuild.
   */
  private _applySelection(id: string | null): void {
    this._selectedId = id
    for (const [cardId, card] of this._cards) {
      card.selected = cardId === id
    }
    this._teleports.setSelected(id)
    this.notify('selected-id')
  }

  /** Phone-width layout: a game opens with a little more of its world in view. */
  get compact(): boolean {
    return this._compact ?? false
  }

  set compact(value: boolean) {
    if (this._compact === value) return
    this._compact = value
    this.notify('compact')
    if (this._frame) this._applyFrame(this._frame)
  }

  /**
   * Whether somebody moves the view right now: with a finger, the wheel or a
   * pinch, until it lies still and nothing holds it. What the canvas does by
   * itself (fit, focus, lifting a card) and the zoom buttons do not count.
   */
  get moving(): boolean {
    return this._moving ?? false
  }

  private _noteMove(): void {
    if (this._restTimer !== 0) GLib.source_remove(this._restTimer)
    this._restTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REST_MS, () => {
      // A finger that rests on the view may go on at any moment.
      if (this._panGesture?.is_active() || this._zoomGesture?.is_active()) return GLib.SOURCE_CONTINUE
      this._restTimer = 0
      this._setMoving(false)
      return GLib.SOURCE_REMOVE
    })
    this._setMoving(true)
  }

  private _setMoving(moving: boolean): void {
    if (this._moving === moving) return
    this._moving = moving
    this.notify('moving')
  }

  /** Current zoom: widget px per laid px (`1` = 100 %). */
  get zoom(): number {
    return this._zoom
  }

  /**
   * Zoom the camera, keeping what lies under `anchor` (viewport-relative
   * px) in place. Without an anchor the viewport centre holds still. A
   * world smaller than the window stays in its middle instead.
   */
  setZoom(zoom: number, anchor?: { x: number; y: number }): void {
    this._isGoingIn = false
    this._stopResting()
    this._zoomTo(zoom, anchor)
  }

  /**
   * So many steps nearer, or farther below 0; beyond a map's own size each is a
   * whole one. `held` is a key that repeats itself.
   */
  stepZoom(steps: number, held = false): void {
    const ahead = this._mapAt()
    const zoom = this._zoom / ATLAS_OWN_SIZE
    const step = stepToBorder(zoom, { steps, held }, ATLAS_ZOOM_RANGE, ahead?.border ?? null, 1)
    this._zoomByHand(step.zoom * ATLAS_OWN_SIZE)
    if (ahead && step.at) this.wayIn?.came(step.at, ahead.id)
  }

  /** The map under `anchor`, or in the middle of the view, if zooming in leads into it. */
  private _mapAt(anchor?: { x: number; y: number }): MapAhead | null {
    if (!this.wayIn?.mayEnter() || !this._hasPage || [...this._cards.values()].some((card) => card.isDragging))
      return null
    const { x, y, w, h } = this.viewportRect()
    const at = { x: x + (anchor?.x ?? w / 2), y: y + (anchor?.y ?? h / 2) }
    for (const [id, body] of this._drawn) {
      const laid = this._laid.get(id)
      if (!laid || at.x < body.x || at.y < body.y || at.x >= body.x + body.w || at.y >= body.y + body.h) continue
      const map = { width: laid.w * ATLAS_OWN_SIZE, height: laid.h * ATLAS_OWN_SIZE }
      return { id, border: borderInto(map, { width: w, height: h }) }
    }
    return null
  }

  /** The map one is about to zoom into, `null` while that is some way off. */
  get mapAhead(): string | null {
    if (!this._isGoingIn) return null
    const ahead = this._mapAt(this._zoomedAt)
    const zoom = this._zoom / ATLAS_OWN_SIZE
    return ahead && zoom >= Math.max(1, ahead.border * AHEAD) ? ahead.id : null
  }

  /** Whether a pinch comes to rest right now. */
  get isEasing(): boolean {
    return this._resting?.state === Adw.AnimationState.PLAYING
  }

  /** Whether one still looks into this map; whoever turned back or went elsewhere does not want it any more. */
  isStillAt(mapId: string): boolean {
    const ahead = this._mapAt(this._zoomedAt)
    return ahead?.id === mapId && this._zoom / ATLAS_OWN_SIZE >= ahead.border - 1e-6
  }

  /** The turn of the wheel that led back here goes on, and is not meant for World. */
  swallowWheel(): void {
    this._wheel.swallow(-1)
    this.add_tick_callback(() => this._wheel.arrived(now()))
  }

  /** Go on to `zoom`, in own sizes of a map, about the point of the window `at`. */
  easeTo(zoom: number, at: { x: number; y: number } | null): void {
    this._whenAllocated(() => {
      const root = this.get_root() as Gtk.Widget | null
      this._easeTo(zoom * ATLAS_OWN_SIZE, (at && root && pointIn(root, this._scroller, at)) || undefined)
    })
  }

  /**
   * Show the maps in their own size, one px of the screen for one of the game.
   * The middle of the view stays, if there is a map; else the nearest comes there.
   */
  showOwnSize(): void {
    const view = this.viewportRect()
    const middle = { x: view.x + view.w / 2, y: view.y + view.h / 2 }
    const away = ({ x, y, w, h }: SceneRect) =>
      Math.hypot(Math.max(x - middle.x, 0, middle.x - x - w), Math.max(y - middle.y, 0, middle.y - y - h))
    const [nearest] = [...this._drawn].sort(([, a], [, b]) => away(a) - away(b))
    this.setZoom(ATLAS_OWN_SIZE)
    if (nearest && away(nearest[1]) > 0) this.focusScene(nearest[0])
  }

  /** Beyond a map's own size a pinch ends at whole px. */
  private _restZoom(): void {
    if (this._pinchCame === 'through') return
    const border = this._pinchCame && this._mapAt(this._pinchAt)?.border
    const most = border ? Math.max(border * ATLAS_OWN_SIZE, this._pinchBase) : ATLAS_ZOOM_MAX
    this._easeTo(restingZoom(Math.min(this._zoom, most)), this._pinchAt)
  }

  private _easeTo(to: number, anchor?: { x: number; y: number }): void {
    const from = this._zoom
    this._stopResting()
    if (from === to) return
    const target = Adw.CallbackAnimationTarget.new((value) => this._zoomTo(value, anchor, Number.POSITIVE_INFINITY))
    this._resting = Adw.TimedAnimation.new(this, from, to, REST_ZOOM_MS, target) as Adw.TimedAnimation
    this._resting.play()
  }

  private _stopResting(): void {
    const resting = this._resting
    this._resting = null
    resting?.pause()
  }

  /** `most`: only what leads into a map goes beyond the usual limit. */
  private _zoomTo(zoom: number, anchor?: { x: number; y: number }, most = ATLAS_ZOOM_MAX): void {
    const clamped = zoom > ATLAS_ZOOM_MAX ? Math.min(most, zoom) : clampAtlasZoom(zoom)
    if (clamped === this._zoom) return
    const { w, h } = this._seen
    const view = zoomedView(this._view, anchor ?? { x: w / 2, y: h / 2 }, this._zoom, clamped)
    this._zoom = clamped
    this._frame = null
    this._relayout((cards) => settled(view, [...cards.values()]))
    this.emit('camera-changed')
  }

  /**
   * Zoom out until the whole world fits the viewport, then centre it.
   * Deferred until the scroller has a real page size, so the math never
   * runs against a zero viewport.
   *
   * The camera stays there (see {@link isFramed}) and is worked out anew on
   * every later viewport change, so the world still fits once the
   * surrounding chrome has taken its share of the allocation.
   */
  fit(): void {
    this._waiting = []
    this._whenAllocated(() => this._applyFrame('all'))
  }

  /**
   * What a game opens with: all of its world, or, where the maps would be too
   * small to know them by, the map it starts on and what lies around it.
   */
  showStart(): void {
    this._waiting = []
    this._whenAllocated(() => this._applyFrame('start'))
  }

  /**
   * Whether the camera shows what {@link fit} or {@link showStart} chose, and
   * nobody looked elsewhere since. A host that persists the camera stores
   * nothing while this is true: it belongs to the window size it was computed
   * for, and doing that anew at the next size is better than a stale one.
   */
  get isFramed(): boolean {
    return this._frame !== null
  }

  /** Whether the canvas shows what it was asked to; before that {@link camera} says nothing. */
  get isCameraReady(): boolean {
    return this._waiting.length === 0
  }

  /** Where one looks, for a host that persists it per project. */
  get camera(): AtlasCamera {
    const { x, y, w, h } = this._view
    const saved = this._closer / this._zoom
    return { zoom: this._zoom, x: (x + w / 2) * saved, y: (y + h / 2) * saved }
  }

  /** Go back to a persisted {@link camera}, once the viewport has a size. */
  restoreCamera(camera: AtlasCamera): void {
    this._waiting = []
    this._whenAllocated(() => {
      this._stopResting()
      this._zoom = restingZoom(camera.zoom)
      this._frame = null
      const drawn = this._zoom / this._closer
      const view = viewAround({ x: camera.x * drawn, y: camera.y * drawn, w: 0, h: 0 }, this._page)
      this._relayout((cards) => settled(view, [...cards.values()]))
      this.emit('camera-changed')
    })
  }

  /**
   * Which spot of a map somebody looks into, to open it there; `null` when they
   * look at it as a whole, or elsewhere. While a double tap opens a map it is
   * what was tapped. Whoever `zoomedThere` always looks at a spot.
   */
  spotOf(sceneId: string, zoomedThere = false): MapSpot | null {
    const map = this._seenMap(sceneId)
    const root = this.get_root() as Gtk.Widget | null
    if (!map || !root || !this.get_mapped()) return null
    const tapped = this._tapped?.sceneId === sceneId ? this._tapped : null
    const spot = spotLookedAt(map, this._clearView(), this._zoom, tapped, zoomedThere)
    if (!spot) return null
    const { x, y } = this.viewportRect()
    const at = pointIn(this._scroller, root, { x: spot.at.x - x, y: spot.at.y - y })
    return at && { ...spot, at }
  }

  /**
   * Somebody comes back from the map, where they saw `spot`. World keeps its
   * zoom; where the map was shown in the same size, it also stays in its place.
   * Whoever `zoomedOut` of it finds it as large and in the same place.
   */
  comeBack(sceneId: string, spot: MapSpot | null, zoomedOut = false): void {
    this._isGoingIn = false
    this._whenAllocated(() => {
      if (spot && zoomedOut) {
        this._stopResting()
        this._zoomTo(spot.zoom * ATLAS_OWN_SIZE)
        this._frame = null
      }
      const root = this.get_root() as Gtk.Widget | null
      const map = this._seenMap(sceneId)
      const isSameSize = spot && Math.abs(spot.zoom * ATLAS_OWN_SIZE - this._zoom) < 1e-6
      const place = isSameSize && root ? pointIn(root, this._scroller, spot.at) : null
      if (!map || !spot || !place || this._showsAll()) {
        this.focusScene(sceneId)
        return
      }
      this._frame = null
      const { x, y, ...page } = viewWithSpot(map, spot, place, this._page)
      const view = { x: x - this._origin.x, y: y - this._origin.y, ...page }
      this._relayout((cards) => (zoomedOut ? view : settled(view, [...cards.values()])))
      this.emit('camera-changed')
    })
  }

  private _seenMap(sceneId: string): SeenMap | null {
    const [scene, laid, body] = [
      this._scenes.find(({ id }) => id === sceneId),
      this._laid.get(sceneId),
      this._drawn.get(sceneId),
    ]
    if (!scene || !laid || !body) return null
    const { tilePx, origin } = scene
    return { body, laid, corner: { x: (origin?.x ?? 0) * tilePx, y: (origin?.y ?? 0) * tilePx } }
  }

  /** Whether the camera follows the window with every map in sight. */
  private _showsAll(): boolean {
    return this._frame !== null && worldFitsViewport([...this._drawn.values()], this._page)
  }

  /**
   * Bring one scene's card into the centre of the viewport. A framed camera
   * that shows every map already stays as it is: centring one would push
   * another off the edge.
   */
  focusScene(sceneId: string): void {
    this._whenAllocated(() => {
      if (!this._drawn.has(sceneId)) return
      if (this._frame && this._showsAll()) {
        this._applyFrame(this._frame)
        return
      }
      this._frame = null
      this._relayout((cards) => {
        const card = cards.get(sceneId)
        return settled(card ? viewAround(card, this._page) : this._view, [...cards.values()])
      })
      this._keepClearOfReserve(sceneId)
      this.emit('camera-changed')
    })
  }

  /** Scroll on where the map would lie under {@link bottomReserve}. */
  private _keepClearOfReserve(sceneId: string | null): void {
    const { hadjustment: h, vadjustment: v } = this._scroller
    const next = this._clearOfReserve(sceneId, this._seen.y)
    if (next !== v.value) this._applyScroll(h.value, next)
  }

  /**
   * How much of the bottom of the view a bar floats over right now. As long as
   * it is there, the lowest card can be scrolled clear of it, also in a world
   * that fits. The view stays where it is when this changes: the room goes only
   * as far as nobody is looking at it.
   */
  set bottomReserve(px: number) {
    if (this._bottomReserve === px) return
    this._bottomReserve = px
    this._layoutBottomRoom()
  }

  /**
   * How much of the bottom of the view lies under buttons, with a bar that is
   * there. The view does not move for it: it is asked when all maps are shown,
   * and the names of lines keep out of it.
   */
  set bottomCover(px: number) {
    if (this._bottomCover === px) return
    this._bottomCover = px
    this._pushViewport()
  }

  /** What the window shows and nothing covers, in surface coords. */
  private _clearView(): SceneRect {
    const { x, y, w, h } = this.viewportRect()
    return { x, y: y + HEADER, w, h: Math.max(0, h - HEADER - this._bottomCover) }
  }

  /** Scroll a map's card up until it is clear of {@link bottomReserve}. Never scrolls sideways. */
  revealAboveBottom(sceneId: string): void {
    this._whenAllocated(() => {
      const v = this._scroller.vadjustment
      const next = this._clearOfReserve(sceneId, v.value)
      if (next === v.value) return
      this._liftTo(next)
    })
  }

  /** `scroll`, or further down if the card would lie under {@link bottomReserve} there. */
  private _clearOfReserve(sceneId: string | null, scroll: number): number {
    const rect = this._drawnCards.get(sceneId ?? '')
    if (!rect || this._bottomReserve === 0) return scroll
    const { page_size: page } = this._scroller.vadjustment
    return scrollClearOfBottom(scroll, rect.y, rect.h, page, this._surfaceH + this._bottomRoom, this._bottomReserve)
  }

  private _liftTo(scroll: number): void {
    const v = this._scroller.vadjustment
    this._stopLift()
    const target = Adw.CallbackAnimationTarget.new((value) => {
      this._seen = { ...this._seen, y: value }
      v.value = value
    })
    const lift = Adw.TimedAnimation.new(this, v.value, scroll, LIFT_MS, target) as Adw.TimedAnimation
    lift.connect('done', () => {
      if (this._lift !== lift) return
      this._lift = null
      // Without animations it is over before the new height has reached the scroller.
      this._applyScrollAxis(v, scroll, this._surfaceH + this._bottomRoom)
      this.emit('camera-changed')
    })
    this._lift = lift
    lift.play()
  }

  private _stopLift(): void {
    const lift = this._lift
    this._lift = null
    lift?.pause()
  }

  /** Room below the lowest card for {@link bottomReserve}, or as much of it as the view still shows. */
  private _layoutBottomRoom(seenTo = this._scroller.vadjustment.value + this._scroller.vadjustment.page_size): void {
    const wanted = Math.max(0, this._bottomReserve - this._padBelow)
    const shown = Math.max(0, seenTo - this._surfaceH)
    this._bottomRoom = Math.max(wanted, Math.min(this._bottomRoom, shown))
    const height = this._surfaceH + this._bottomRoom
    this._surface.set_size_request(this._surfaceW, height)
    this._teleports.set_size_request(this._surfaceW, height)
  }

  /** Mark one map as the game's start map — it gets the start badge. */
  setStartMapId(sceneId: string | null): void {
    this._startMapId = sceneId || null
    for (const [id, card] of this._cards) card.startMap = id === this._startMapId
    this._relayout()
  }

  /**
   * Paint presence onto the cards: `bySceneId` maps a map's id to the
   * people editing it right now (REDESIGN.md § 4.7).
   *
   * A walk over the existing cards, like {@link setStartMapId} — never a
   * rebuild. Presence changes on every navigation anyone makes, and
   * rebuilding would drop the injected map previews and restart the
   * atlas layout mid-drag.
   */
  setPeerMarkers(bySceneId: ReadonlyMap<string, readonly PeerMarker[]>): void {
    this._peerMarkers = bySceneId
    const cards = [...this._cards]
    for (const [id, card] of cards) card.setPeers(bySceneId.get(id) ?? [])
    // The dots stand beside the name. A card in the hand is laid out when it is let go.
    if (!cards.some(([, card]) => card.isDragging)) this._relayout()
  }

  /** Total scrollable surface size (drawn world + the room around it). */
  get contentSize(): { width: number; height: number } {
    return { width: this._surfaceW, height: this._surfaceH }
  }

  /**
   * Drawn card body rects in surface coords, in scene order — feeds the
   * overview minimap, which shares the canvas's coordinate space.
   */
  sceneRects(): SceneRect[] {
    return this._scenes.map((scene) => this._drawn.get(scene.id) ?? { x: 0, y: 0, w: 0, h: 0 })
  }

  /**
   * The place to save for a new map: near the middle of the view, or near
   * the map `beside`, and on top of no other. `null` when nothing is drawn
   * yet that it could be measured by.
   */
  placeFor(scene: SampleScene, beside: string | null = null): { x: number; y: number } | null {
    const { x, y, w, h } = this._view
    const seen = { x: x / this._zoom, y: y / this._zoom, w: w / this._zoom, h: h / this._zoom }
    const near = beside === null ? seen : this._laid.get(beside)
    if (!near || !(near.w > 0) || !(near.h > 0) || this._drawnCards.size === 0) return null
    const middle = { x: near.x + near.w / 2, y: near.y + near.h / 2 }
    return savedCorner(scene, newMapAt(sceneGeometry(scene), middle, [...this._laid.values()]), this._closer)
  }

  /** Current visible region in surface coords (scroll offset + page size). */
  viewportRect(): SceneRect {
    const h = this._scroller.hadjustment
    const v = this._scroller.vadjustment
    return { x: h.value, y: v.value, w: h.page_size, h: v.page_size }
  }

  /** Size of the window onto the surface. */
  private get _page(): { w: number; h: number } {
    return { w: this._scroller.hadjustment.page_size, h: this._scroller.vadjustment.page_size }
  }

  private get _hasPage(): boolean {
    const { w, h } = this._page
    return w > 0 && h > 0
  }

  /** What the window shows, in px of the cards and not of the surface. */
  private get _view(): SceneRect {
    const { x, y, w, h } = this.viewportRect()
    return { x: x - this._origin.x, y: y - this._origin.y, w, h }
  }

  /** The scroller's adjustments — hosts subscribe to `value-changed` for live overview sync. */
  get adjustments(): { h: Gtk.Adjustment; v: Gtk.Adjustment } {
    return { h: this._scroller.hadjustment, v: this._scroller.vadjustment }
  }

  vfunc_map(): void {
    super.vfunc_map()
    const pan = this._ensurePanGesture()
    this._signals.connect(pan, 'drag-begin', (gesture: Gtk.GestureDrag, x: number, y: number) =>
      this._onPanBegin(gesture, x, y),
    )
    this._signals.connect(pan, 'drag-update', (_g: Gtk.GestureDrag, dx: number, dy: number) => {
      this._isTapSoFar &&= isTap(dx, dy)
      this._scroller.hadjustment.value = this._panStart.h - dx
      this._scroller.vadjustment.value = this._panStart.v - dy
    })
    this._signals.connect(pan, 'drag-end', (_g: Gtk.GestureDrag, dx: number, dy: number) => {
      if (this._panOnBackdrop && isTap(dx, dy)) this._deselect()
      this._panOnBackdrop = false
      this._isTapSoFar = false
    })

    const keys = this._ensureKeyController()
    this._signals.connect(keys, 'key-pressed', (_c: Gtk.EventControllerKey, keyval: number) => {
      if (keyval !== Gdk.KEY_Escape || !this._selectedId) return false
      this._deselect()
      return true
    })

    const pinch = this._ensureZoomGesture()
    this._signals.connect(pinch, 'begin', () => {
      this._stopResting()
      this._pinchBase = this._zoom
      this._pinchCame = null
      this._pinch = new PinchToBorder(
        this._zoom / ATLAS_OWN_SIZE,
        this._mapAt(this._pinchAnchor(pinch))?.border ?? null,
        1,
      )
    })
    this._signals.connect(pinch, 'end', () => this._restZoom())
    this._signals.connect(pinch, 'scale-changed', (gesture: Gtk.GestureZoom, scale: number) => {
      this._pinchTo(scale, this._pinchAnchor(gesture))
    })

    const scroll = this._ensureScrollController()
    this._signals.connect(scroll, 'scroll', (controller: Gtk.EventControllerScroll, _dx: number, dy: number) =>
      this._onScroll(controller, dy),
    )

    const motion = this._ensureMotionController()
    this._signals.connect(motion, 'motion', (_c: Gtk.EventControllerMotion, x: number, y: number) =>
      this._teleports.setHoverPoint({ x, y }),
    )
    this._signals.connect(motion, 'leave', () => this._teleports.setHoverPoint(null))

    const chips = this._ensureChipGesture()
    this._signals.connect(chips, 'pressed', (gesture: Gtk.GestureClick, _n: number, x: number, y: number) =>
      this._onSurfacePressed(gesture, x, y),
    )

    // The overlay's edge chips and its dimming are answered against the
    // visible region, which scrolling moves without any layout pass
    // running — so the viewport is pushed from the adjustments too, not
    // only from `_layoutPass`.
    this._signals.connect(this._scroller.hadjustment, 'value-changed', () => this._onScrolled())
    this._signals.connect(this._scroller.vadjustment, 'value-changed', () => {
      this._onScrolled()
      // Whoever scrolls up again leaves the room of a bar that is gone.
      if (this._bottomRoom > 0 && this._bottomReserve === 0) this._layoutBottomRoom()
    })
    this._pushViewport()

    // The surface has room for what the CURRENT viewport shows, and a framed
    // camera is only valid for the size it was computed for — so a resized
    // viewport has to re-run both.
    this._signals.connect(this._scroller.hadjustment, 'notify::page-size', () =>
      this._afterAllocation(() => this._onViewportResized()),
    )
    this._signals.connect(this._scroller.vadjustment, 'notify::page-size', () =>
      this._afterAllocation(() => this._onViewportResized()),
    )
    // Unmapping drops these idles, and a canvas that comes back in the same size is not told of it again.
    this._afterAllocation(() => this._onViewportResized())
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    this._pending.disconnectAll()
    this._scrollPending.disconnectAll()
    this._cancelScrollWrites()
    this._stopLift()
    // Nobody comes back to a zoom between two steps.
    if (this._resting) this.setZoom(restingZoom(this._zoom), this._pinchAt)
    if (this._restTimer !== 0) GLib.source_remove(this._restTimer)
    this._restTimer = 0
    this._setMoving(false)
    for (const id of this._layoutIdles) GLib.source_remove(id)
    this._layoutIdles.clear()
    // A `set_parent`ed popover is a real child of the overlay and has
    // to be taken off by hand, or the overlay is finalized with
    // children still attached. `_ensureMapMenu` re-parents it on the
    // next press.
    if (this._mapMenu?.get_parent()) {
      this._mapMenu.popdown()
      this._mapMenu.unparent()
      this._mapMenu = null
    }
    if (this._lineMenu?.get_parent()) {
      this._lineMenu.popdown()
      this._lineMenu.unparent()
      this._lineMenu = null
      this._teleports.setPressedPoint(null)
    }
    super.vfunc_unmap()
  }

  /**
   * Run `fn` once the scroller has a real page size: now if it already has
   * one, otherwise on its first allocation, after what waits for that already.
   * It goes on waiting while the canvas is unmapped.
   */
  private _whenAllocated(fn: () => void): void {
    this._waiting.push(fn)
    if (this._hasPage) {
      this._runWaiting()
      return
    }
    this._pending.disconnectAll()
    this._pending.connectUntil(this._scroller.hadjustment, 'notify::page-size', () => {
      if (this._page.w <= 0) return false
      this._afterAllocation(() => this._onViewportResized())
      return true
    })
  }

  private _runWaiting(): void {
    const waiting = this._waiting
    this._waiting = []
    for (const fn of waiting) fn()
  }

  /**
   * Show the whole world, or its beginning, in the viewport as it is right now.
   *
   * Reentrancy-guarded: the pass re-sizes the surface, which allocates,
   * which can notify `page-size` straight back into
   * {@link _onViewportResized}.
   */
  private _applyFrame(frame: Frame): void {
    if (this._framing) return
    this._framing = true
    try {
      const page = this._page
      const laid = [...this._laid.values()]
      const covered = this._bottomCover
      const start = Math.max(0, [...this._laid.keys()].indexOf(this._startMapId ?? ''))
      this._stopResting()
      this._frame = frame
      const opening = { start, isPhone: this.compact, covered }
      this._zoom = frame === 'all' ? fitZoom(laid, page, covered) : startZoom(laid, page, opening)
      this._relayout((cards) => {
        const rects = [...cards.values()]
        const first = cards.get(this._startMapId ?? '') ?? rects[0]
        return frame === 'start' && first ? viewOfStart(rects, first, page, covered) : viewOfAll(rects, page, covered)
      })
      if (frame === 'all') this._shrinkUntilItFits(page)
      this._keepClearOfReserve(this._selectedId)
    } finally {
      this._framing = false
    }
    this.emit('camera-changed')
  }

  /** The names do not shrink with the maps, and may reach over the edge. */
  private _shrinkUntilItFits(page: { w: number; h: number }): void {
    const free = { w: page.w, h: page.h - HEADER - this._bottomCover }
    for (let pass = 0; pass < FIT_PASSES; pass += 1) {
      const next = steppedZoom(this._zoom, -1, 1 / FIT_STEP)
      if (next === this._zoom || worldFitsViewport([...this._drawnCards.values()], free)) return
      this._zoom = next
      this._relayout((cards) => viewOfAll([...cards.values()], page, this._bottomCover))
    }
  }

  /**
   * React to the scroller's viewport changing size.
   *
   * A framed camera is worked out anew: `fit()` runs as soon as the
   * scroller has *any* page size, which on startup is the window's full
   * height — before the 48 px header bar has been subtracted. Without this
   * the world opened a few percent too large and the bottom row of cards
   * sat clipped off the viewport forever. Any other camera keeps the
   * middle of what it showed.
   */
  private _onViewportResized(): void {
    if (!this._hasPage) return
    if (this._waiting.length > 0) {
      this._runWaiting()
      return
    }
    const page = this._page
    const { x, y, w, h } = this._seen
    if (page.w === w && page.h === h) return
    if (this._frame) {
      this._applyFrame(this._frame)
      return
    }
    const view = viewAround({ x: x - this._origin.x, y: y - this._origin.y, w, h }, page)
    this._relayout((cards) => settled(view, [...cards.values()]))
  }

  /** Whoever scrolls looks elsewhere. What the viewport does to the offsets while it is resized does not count. */
  private _onScrolled(): void {
    const view = this.viewportRect()
    const { x, y, w, h } = this._seen
    if (view.w === w && view.h === h && !this._relayouting) {
      const isMoved = Math.hypot(view.x - x, view.y - y) > 1
      if (isMoved) this._frame = null
      if (isMoved && !this._isTapSoFar) this._noteMove()
      this._seen = view
    }
    this._pushViewport()
  }

  /**
   * Write both scroll offsets, re-applying each once the adjustment's
   * `upper` catches up. `set_size_request` on the surface only reaches
   * the adjustments on the next allocation, so a value aimed at the
   * freshly grown surface would otherwise be clamped to the old range
   * and the camera would land short.
   */
  private _applyScroll(x: number, y: number): void {
    this._stopLift()
    this._scrollPending.disconnectAll()
    this._cancelScrollWrites()
    this._seen = { x: Math.max(0, x), y: Math.max(0, y), ...this._page }
    this._applyScrollAxis(this._scroller.hadjustment, x, this._surfaceW)
    this._applyScrollAxis(this._scroller.vadjustment, y, this._surfaceH + this._bottomRoom)
  }

  private _applyScrollAxis(adjustment: Gtk.Adjustment, target: number, length: number): void {
    const want = Math.max(0, target)
    // The surface has this length from the next allocation on. Without it a zoom shows one frame somewhere else.
    if (adjustment.upper < length) adjustment.upper = length
    adjustment.value = want
    // Landed where we aimed — the adjustment's range already covers it.
    if (adjustment.value >= want - 0.5) return
    this._scrollPending.connectUntil(adjustment, 'notify::upper', () => {
      this._queueScrollWrite(adjustment, want)
      return true
    })
  }

  /**
   * Run `fn` once GTK's allocation pass is over. `page-size` is notified
   * from inside it, and a surface resized there is not allocated again: the
   * scroll that centres a fit was then clamped to the old range, and the
   * world stayed cut off until the first touch.
   */
  private _afterAllocation(fn: () => void): void {
    let id = 0
    id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._layoutIdles.delete(id)
      fn()
      return GLib.SOURCE_REMOVE
    })
    this._layoutIdles.add(id)
  }

  /**
   * Write a scroll offset from an idle instead of straight away.
   *
   * `Gtk.Viewport` emits `notify::upper` from inside its own
   * `size_allocate`, and the re-allocation an adjustment write asks for
   * there is dropped: the adjustment ends up holding the new offset
   * while the viewport keeps drawing the child at the old one, with
   * nothing left to correct it. That is what left a fitted world
   * clipped — only on the viewport sizes where the first write got
   * clamped and the deferred re-apply was needed at all, which is why
   * it looked like a desktop-only bug.
   */
  private _queueScrollWrite(adjustment: Gtk.Adjustment, want: number): void {
    let id = 0
    id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._scrollIdles.delete(id)
      adjustment.value = Math.max(0, Math.min(want, adjustment.upper - adjustment.page_size))
      return GLib.SOURCE_REMOVE
    })
    this._scrollIdles.add(id)
  }

  /** Drop scroll writes that never got their idle (re-fit, unmap). */
  private _cancelScrollWrites(): void {
    for (const id of this._scrollIdles) GLib.source_remove(id)
    this._scrollIdles.clear()
  }

  /**
   * Drag on the empty atlas backdrop pans the scrolled view (a drag on
   * a card moves the card instead, via the card's own gesture). The
   * gesture lives on the SCROLLER — its coordinates are viewport-stable,
   * so adjusting the scroll position doesn't shift the gesture's own
   * reference frame (the same feedback loop the cards' parent-space drag
   * math guards against). Created once and kept; `vfunc_unmap` releases
   * its handlers, not the controller.
   */
  private _ensurePanGesture(): Gtk.GestureDrag {
    if (this._panGesture) return this._panGesture
    const pan = new Gtk.GestureDrag()
    this._scroller.add_controller(pan)
    this._panGesture = pan
    return pan
  }

  private _ensureKeyController(): Gtk.EventControllerKey {
    if (this._keyController) return this._keyController
    const keys = new Gtk.EventControllerKey()
    this.add_controller(keys)
    this._keyController = keys
    return keys
  }

  /** Drop the selection; a no-op when nothing is selected. */
  private _deselect(): void {
    if (!this._selectedId) return
    this._applySelection(null)
    this.emit('scene-deselected')
  }

  /** Pinch-to-zoom, also on the scroller so its centre is viewport-relative. */
  private _ensureZoomGesture(): Gtk.GestureZoom {
    if (this._zoomGesture) return this._zoomGesture
    const pinch = new Gtk.GestureZoom()
    this._scroller.add_controller(pinch)
    this._zoomGesture = pinch
    return pinch
  }

  /**
   * Ctrl+scroll zoom. Runs in the CAPTURE phase so it sees the event
   * before the `ScrolledWindow` turns it into a scroll, and claims only
   * the modified ones — plain scrolling still pans.
   */
  private _ensureScrollController(): Gtk.EventControllerScroll {
    if (this._scrollController) return this._scrollController
    const scroll = Gtk.EventControllerScroll.new(Gtk.EventControllerScrollFlags.VERTICAL)
    scroll.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
    this._scroller.add_controller(scroll)
    this._scrollController = scroll
    return scroll
  }

  /**
   * Pointer tracking for the overlay's hover state. It sits on the
   * `Gtk.Fixed`, not on the overlay: the overlay is `can_target = false`
   * so it never sees an event, while the surface is the deepest
   * targetable widget here and a bubble-phase controller on it also
   * reports the motion that passed over a card — in exactly the surface
   * coords the overlay draws in.
   */
  private _ensureMotionController(): Gtk.EventControllerMotion {
    if (this._motionController) return this._motionController
    const motion = new Gtk.EventControllerMotion()
    this._surface.add_controller(motion)
    this._motionController = motion
    return motion
  }

  /**
   * Primary presses on the surface, for the edge chips the overlay draws
   * where a line leaves the viewport. Also on the surface, for the same
   * reason as {@link _ensureMotionController}.
   */
  private _ensureChipGesture(): Gtk.GestureClick {
    if (this._chipGesture) return this._chipGesture
    const click = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY })
    this._surface.add_controller(click)
    this._chipGesture = click
    return click
  }

  /**
   * A primary press on the surface, answered against what the overlay
   * drew there. A chip first, then a line: a chip sits ON a line's far
   * end, so testing the line first would make every chip unreachable.
   *
   * A chip names the map a line leads to off-screen; pressing it scrolls
   * that map into view and nothing else. Deliberately not a selection:
   * the chip is a way to follow a connection, and a user who was
   * comparing it against the map they had picked would lose that pick.
   *
   * Between the two, a press that landed on a CARD is handed back: a
   * line ends on the door's own tile, so a plain click on a card near
   * one of its doors is within the line's hit radius, and testing the
   * line here would open a popover where the user asked to pick the
   * map. The chips are tested before that check because they are drawn
   * at the viewport edge, over whatever card happens to be there.
   *
   * Claims the sequence only on a hit, so an ordinary press on empty
   * surface still reaches the backdrop pan.
   */
  private _onSurfacePressed(gesture: Gtk.GestureClick, x: number, y: number): void {
    const mapId = this._teleports.chipAt({ x, y })
    if (mapId) {
      gesture.set_state(Gtk.EventSequenceState.CLAIMED)
      this.focusScene(mapId)
      return
    }
    if (this._surface.pick(x, y, Gtk.PickFlags.DEFAULT) !== this._surface) return
    const hit = this._teleports.connectionAt({ x, y })
    if (!hit) return
    gesture.set_state(Gtk.EventSequenceState.CLAIMED)
    this._popupLineMenu(hit, x, y)
  }

  /**
   * Open a line's popover (REDESIGN.md § 6.2) at the press position.
   *
   * The model is built fresh per press — `Gtk.PopoverMenu` takes
   * ownership of it — and carries the doors in its action targets, so
   * the canvas needs no "selected connection" state and the host needs
   * no new signal: the items are plain window actions.
   */
  private _popupLineMenu(hit: ConnectionHit, x: number, y: number): void {
    const facts = this._connectionMenuFacts(hit)
    if (!facts) return
    const menu = this._ensureLineMenu()
    menu.set_menu_model(buildConnectionMenu(facts))
    // A finger does not hover: only this says which line the menu is about.
    this._teleports.setPressedPoint({ x, y })
    const point = new Graphene.Point()
    point.init(x, y)
    const [ok, inOverlay] = this._surface.compute_point(this._overlay, point)
    if (!ok) return
    menu.set_pointing_to(
      new Gdk.Rectangle({ x: Math.round(inOverlay.x), y: Math.round(inOverlay.y), width: 1, height: 1 }),
    )
    menu.popup()
  }

  private _ensureLineMenu(): Gtk.PopoverMenu {
    if (this._lineMenu) return this._lineMenu
    const menu = new Gtk.PopoverMenu({ hasArrow: false })
    menu.set_parent(this._overlay)
    this._signals.connect(menu, 'closed', () => this._teleports.setPressedPoint(null))
    this._lineMenu = menu
    return menu
  }

  /**
   * Name the doors behind a hit for the menu.
   *
   * The tiles come from the connection's own ends, which the model
   * documents as the door's tile for `from` and — for a pair — the
   * partner door's tile for `to`; `pairDoors` emits a pair at the lower
   * door index, so `doors[0]` is always the `from` end. They are only
   * ever shown, never acted on: the placement id is the identity.
   */
  private _connectionMenuFacts(hit: ConnectionHit): ConnectionMenuFacts | null {
    const { connection, doors } = hit
    if (!doors.length) return null
    const ends = [connection.from, connection.to]
    return {
      kind: connection.kind,
      doors: doors.map((door, index) => ({
        mapId: door.mapId,
        mapName: this._sceneName(door.mapId),
        placementId: door.placementId,
        tileX: ends[index]?.tileX ?? 0,
        tileY: ends[index]?.tileY ?? 0,
        shared: door.shared,
      })),
      farMapName: connection.kind === 'one-way' && connection.to ? this._sceneName(connection.to.mapId) : null,
    }
  }

  /** A map's display name, falling back to its id for a map we don't hold. */
  private _sceneName(id: string): string {
    return this._scenes.find((scene) => scene.id === id)?.name ?? id
  }

  /** Hand the overlay the visible region, in the coords it draws in. */
  private _pushViewport(): void {
    const view = this.viewportRect()
    this._teleports.setViewport(this._clearView())
    for (const [id, body] of this._drawn) {
      const preview = this._cards.get(id)?.previewWidget
      if (preview instanceof MapPreview) preview.setSeen(seenPart(body, view, SEEN_AHEAD))
    }
  }

  private _onScroll(controller: Gtk.EventControllerScroll, dy: number): boolean {
    const state = controller.get_current_event_state()
    if (!(state & Gdk.ModifierType.CONTROL_MASK)) return false
    this._noteMove()
    const notches = controller.get_unit() === Gdk.ScrollUnit.WHEEL ? dy : notchesOf(dy)
    this._zoomByWheel(-notches, this._pointerAnchor(controller))
    return true
  }

  private _zoomByWheel(notches: number, anchor?: { x: number; y: number }): void {
    const ahead = this._mapAt(anchor)
    const { zoom, at } = this._wheel.turned(this._zoom / ATLAS_OWN_SIZE, notches, ahead?.border ?? null, now())
    this._zoomByHand(zoom * ATLAS_OWN_SIZE, anchor)
    if (ahead && at) this.wayIn?.came(at, ahead.id)
  }

  private _zoomByHand(zoom: number, anchor?: { x: number; y: number }, most?: number): void {
    // At the border it is nearer that one wants, though nothing moves.
    if (zoom !== this._zoom) this._isGoingIn = zoom > this._zoom
    this._zoomedAt = anchor
    this._stopResting()
    this._zoomTo(zoom, anchor, most)
  }

  private _pinchTo(scale: number, anchor?: { x: number; y: number }): void {
    if (this._pinchCame === 'through') return
    this._noteMove()
    this._pinchAt = anchor
    const ahead = this._mapAt(anchor)
    const wanted = (this._pinchBase * scale) / ATLAS_OWN_SIZE
    const { zoom, at } = this._pinch.to(wanted, ahead?.border ?? null)
    this._zoomByHand(zoom * ATLAS_OWN_SIZE, anchor, at ? Number.POSITIVE_INFINITY : undefined)
    const isNews = at !== this._pinchCame
    this._pinchCame = at
    if (!ahead || !at || !isNews) return
    if (at === 'through') {
      this._easeTo(beyondBorder(Math.max(ahead.border, this._pinchBase / ATLAS_OWN_SIZE), 1) * ATLAS_OWN_SIZE, anchor)
    }
    this.wayIn?.came(at, ahead.id)
  }

  /** The pinch centre, already in the scroller's (viewport) coordinates. */
  private _pinchAnchor(gesture: Gtk.GestureZoom): { x: number; y: number } | undefined {
    const [ok, x, y] = gesture.get_bounding_box_center()
    return ok ? { x, y } : undefined
  }

  /**
   * The pointer position of the controller's current event, in the
   * scroller's coordinates. Event positions are surface-relative, so the
   * native's own surface transform comes off first. Returns `undefined`
   * when the event carries no position — the caller then zooms around
   * the viewport centre.
   */
  private _pointerAnchor(controller: Gtk.EventController): { x: number; y: number } | undefined {
    const event = controller.get_current_event()
    const native = this.get_native()
    if (!event || !native) return undefined
    const [hasPosition, surfaceX, surfaceY] = event.get_position()
    if (!hasPosition) return undefined
    const [offsetX, offsetY] = native.get_surface_transform()
    const at = { x: surfaceX - offsetX, y: surfaceY - offsetY }
    return pointIn(native as unknown as Gtk.Widget, this._scroller, at) ?? undefined
  }

  /** Capture the scroll origin, unless the press landed on a card (then deny). */
  private _onPanBegin(gesture: Gtk.GestureDrag, x: number, y: number): void {
    const point = new Graphene.Point()
    point.init(x, y)
    const [ok, inSurface] = this._scroller.compute_point(this._surface, point)
    const picked = ok ? this._surface.pick(inSurface.x, inSurface.y, Gtk.PickFlags.DEFAULT) : null
    // A press on a card belongs to that card's own gestures, and one on
    // an edge chip or a door line to `_onSurfacePressed`. Both are
    // drawn by a `can_target = false` overlay, so `pick` cannot see
    // them and they are tested by hand — claim order between two
    // gestures on different widgets is not worth relying on for a pan
    // that would swallow the press.
    const overlayPoint = { x: inSurface.x, y: inSurface.y }
    const onOverlay =
      ok && (this._teleports.chipAt(overlayPoint) !== null || this._teleports.connectionAt(overlayPoint) !== null)
    if (onOverlay || (picked && picked !== (this._surface as Gtk.Widget))) {
      gesture.set_state(Gtk.EventSequenceState.DENIED)
      this._panOnBackdrop = false
      return
    }
    this._panOnBackdrop = true
    this._isTapSoFar = true
    this._stopLift()
    this._panStart = { h: this._scroller.hadjustment.value, v: this._scroller.vadjustment.value }
  }

  private _rebuildCards(): void {
    // A card that stays is only told what is new: a friend draws while
    // somebody drags one here, and a new card would let go of it.
    const kept = new Map(this._cards)
    this._cards.clear()
    this._drawn.clear()
    this._offsets.clear()

    for (const scene of this._scenes) {
      const held = kept.get(scene.id)
      kept.delete(scene.id)
      const card = held ?? new SceneCard()
      card.setScene(scene)
      card.startMap = scene.id === this._startMapId
      card.setPeers(this._peerMarkers.get(scene.id) ?? [])
      this._injectPreviewIfAvailable(card, scene)
      this._cards.set(scene.id, card)
      if (held) continue
      card.connect('clicked', () => {
        if (card.isDragging) return
        this.selectedId = scene.id
        this.emit('scene-selected', scene.id)
      })
      card.connect('scene-activated', () => {
        const at = card.doubleTapAt
        const body = this._drawn.get(scene.id)
        this._tapped = at && body ? { sceneId: scene.id, x: body.x + at.x * body.w, y: body.y + at.y * body.h } : null
        this.emit('scene-opened', scene.id)
        this._tapped = null
      })
      this._wireDrag(scene.id, card)
      this._wireContextMenu(scene.id, card)
      this._wireArrows(scene.id, card)
      // Placed for real by the next layout pass.
      this._surface.put(card, 0, 0)
    }
    for (const card of kept.values()) discard(this._surface, card)
  }

  /**
   * For real projects (where the host passed us a `GameProjectResource`),
   * swap the card's default mini-map placeholder for a `MapPreview` that
   * paints the scene's actual tile data, the whole map in whatever size the
   * camera gave the card; {@link _pushViewport} tells it what of that is
   * seen. Falls through to the default placeholder if the resource has no
   * matching map.
   */
  private _injectPreviewIfAvailable(card: SceneCard, scene: SampleScene): void {
    if (!this._projectResource?.maps.get(scene.id)) {
      card.setPreviewWidget(null)
      return
    }
    const preview = card.previewWidget instanceof MapPreview ? card.previewWidget : new MapPreview()
    if (card.previewWidget !== preview) card.setPreviewWidget(preview)
    void preview.setFromResource(this._projectResource, scene.id)
  }

  /**
   * Long press (touch) and secondary click (pointer) on a card open the
   * map context menu. Both select the card FIRST: every item in the
   * menu is a stateless window action that reads the host's current
   * selection, so the menu must never open against a different map than
   * the one that was pressed.
   *
   * The controllers go with their card; only the popover is shared.
   */
  private _wireContextMenu(sceneId: string, card: SceneCard): void {
    const open = (x: number, y: number): void => {
      this.selectedId = sceneId
      this.emit('scene-selected', sceneId)
      this._popupMapMenu(card, x, y)
    }

    const longPress = new Gtk.GestureLongPress()
    signalsOf(card).connect(longPress, 'pressed', (_g: Gtk.GestureLongPress, x: number, y: number) => open(x, y))
    card.add_controller(longPress)

    const secondary = new Gtk.GestureClick({ button: Gdk.BUTTON_SECONDARY })
    signalsOf(card).connect(secondary, 'pressed', (_g: Gtk.GestureClick, _n: number, x: number, y: number) =>
      open(x, y),
    )
    card.add_controller(secondary)
    onMenuKey(card, () => {
      open(card.get_width() / 2, card.get_height() / 2)
      returnFocusTo(card, this._ensureMapMenu())
    })
  }

  /** The arrows go from map to map, and with Shift they take the map along, as they do a thing on a map. */
  private _wireArrows(sceneId: string, card: SceneCard): void {
    onArrows(card, 0, (dx, dy) => {
      const next = neighbourOf(this._drawn, sceneId, [dx, dy])
      if (!next) return true
      this._cards.get(next)?.grab_focus()
      this.selectedId = next
      this.emit('scene-drag-began', next)
      return true
    })
    onArrows(card, Gdk.ModifierType.SHIFT_MASK, (dx, dy) => {
      const scene = this._scenes.find(({ id }) => id === sceneId)
      const rect = this._laid.get(sceneId)
      if (!scene || !rect) return true
      this._placeScene(scene, steppedAside(rect, [dx, dy], ARROW_STEP, this._othersThan(sceneId)))
      return true
    })
  }

  /** Put a map where it is drawn at `laid` from now on. */
  private _placeScene(scene: SampleScene, laid: SceneRect): void {
    Object.assign(scene, savedCorner(scene, laid, this._closer), { placed: true })
    this._layMaps()
    this._relayout()
    this.emit('scene-moved', scene.id, scene.x, scene.y)
    this.emit('world-changed')
  }

  /** Point the shared menu at a position in CARD coords and open it. */
  private _popupMapMenu(card: SceneCard, x: number, y: number): void {
    const menu = this._ensureMapMenu()
    const point = new Graphene.Point()
    point.init(x, y)
    const [ok, inOverlay] = card.compute_point(this._overlay, point)
    if (!ok) return
    menu.set_pointing_to(
      new Gdk.Rectangle({ x: Math.round(inOverlay.x), y: Math.round(inOverlay.y), width: 1, height: 1 }),
    )
    menu.popup()
  }

  private _ensureMapMenu(): Gtk.PopoverMenu {
    if (this._mapMenu) return this._mapMenu
    const menu = new Gtk.PopoverMenu({ hasArrow: false, menuModel: buildMapContextMenu() })
    menu.set_parent(this._overlay)
    this._mapMenu = menu
    return menu
  }

  private _wireDrag(sceneId: string, card: SceneCard): void {
    // Captured at drag-begin: the card's and body's surface positions.
    // Drag deltas arrive in surface px, so the move is done in surface
    // space and only the release is converted to a place.
    let bodyOrigin = { x: 0, y: 0 }
    let cardOrigin = { x: 0, y: 0 }
    // Set for the whole drag when the press landed on a door's drag
    // handle: the same gesture then aims that door instead of moving
    // the card. One stream, two meanings, decided once at begin —
    // a second gesture competing for the press would make which one
    // wins depend on controller order.
    let connect: { door: DoorRef; from: { x: number; y: number }; press: { x: number; y: number } } | null = null
    card.connect('scene-drag-begin', () => {
      const scene = this._scenes.find((s) => s.id === sceneId)
      const rect = this._drawn.get(sceneId)
      if (!scene || !rect) return

      const press = card.pressInParent
      const handle = press ? this._teleports.handleAt(press) : null
      if (press && handle) {
        connect = { door: handle.door, from: handle.point, press }
        this._teleports.setConnectDrag({ from: handle.point, to: press })
        return
      }
      connect = null

      const offset = this._offsets.get(sceneId) ?? { x: 0, y: 0 }
      bodyOrigin = { x: rect.x, y: rect.y }
      cardOrigin = { x: rect.x - offset.x, y: rect.y - offset.y }
      this.selectedId = sceneId
      // Distinct from `scene-selected` (click): drag-begin still
      // selects the card so the inspector can refresh its content,
      // but the host MUST NOT auto-open the inspector here — on
      // smartphone widths the overlay drawer would cover the
      // canvas the moment the drag starts.
      this.emit('scene-drag-began', sceneId)
    })
    card.connect('scene-drag-update', (_c: SceneCard, dx: number, dy: number) => {
      if (connect) {
        this._teleports.setConnectDrag({
          from: connect.from,
          to: { x: connect.press.x + dx, y: connect.press.y + dy },
        })
        return
      }
      const rect = this._drawn.get(sceneId)
      if (!rect) return
      this._surface.move(card, cardOrigin.x + dx, cardOrigin.y + dy)
      // Patch the drawn rects so the teleport overlay follows the card
      // mid-drag. Cheap enough to do on every motion event.
      rect.x = bodyOrigin.x + dx
      rect.y = bodyOrigin.y + dy
      const cardRect = this._drawnCards.get(sceneId)
      if (cardRect) {
        cardRect.x = cardOrigin.x + dx
        cardRect.y = cardOrigin.y + dy
      }
      this._teleports.setWorld(this._scenes, this._teleportData, this._drawn, this._drawnCards)
    })
    card.connect('scene-drag-end', (_c: SceneCard, dx: number, dy: number) => {
      if (connect) {
        const { door, press } = connect
        connect = null
        this._teleports.setConnectDrag(null)
        // A drop on the backdrop is a cancel, not a clear: letting go
        // over nothing is how a user abandons a drag they started by
        // accident, and silently unlinking the door would be the one
        // outcome they cannot undo from the atlas.
        const target = this._teleports.dropTargetAt({ x: press.x + dx, y: press.y + dy })
        if (!target) return
        this.emit('door-retargeted', door.mapId, door.placementId, target.mapId, target.tile.x, target.tile.y)
        return
      }
      const scene = this._scenes.find((s) => s.id === sceneId)
      // Counted from where the map is seen, which is not where it is saved if it had to step aside.
      const rect = this._laid.get(sceneId)
      if (!scene || !rect) return
      const at = { ...rect, x: rect.x + dx / this._zoom, y: rect.y + dy / this._zoom }
      this._placeScene(scene, droppedAt(at, this._othersThan(sceneId)))
    })
  }

  /**
   * Re-place every card for the current zoom, and show of them what `look`
   * says, or what the window shows already. Guarded: the pass changes the
   * surface's size request, which allocates, which can notify `page-size`
   * straight back into here.
   */
  private _relayout(look: (cards: ReadonlyMap<string, SceneRect>) => SceneRect = () => this._view): void {
    if (this._relayouting) return
    this._relayouting = true
    try {
      this._layoutPass(look)
    } finally {
      this._relayouting = false
    }
    this._pushViewport()
  }

  /**
   * One layout pass, in four steps:
   * 1. scale the laid rects to body rects at the current zoom,
   * 2. find out which names have room, hand each body size to its card and
   *    take the FULL card back (the title can be wider than the body and
   *    always sits above it, so a card's top-left is its body's minus the
   *    title overhang),
   * 3. make the surface as large as the cards and the view need,
   * 4. place the cards and publish the drawn rects.
   */
  private _layoutPass(look: (cards: ReadonlyMap<string, SceneRect>) => SceneRect): void {
    const rects = drawnRects([...this._laid.values()], this._zoom)
    const bodies = new Map([...this._laid.keys()].map((id, index) => [id, rects[index]]))
    const drawn = this._scenes.flatMap(({ id }) => {
      const [card, body] = [this._cards.get(id), bodies.get(id)]
      return card && body && body.w > 0 ? [{ id, card, body }] : []
    })
    withinReach(drawn.map(({ body }) => body)).forEach((body, index) => {
      drawn[index].body = body
    })
    const isNamed = namesWithRoom(
      drawn.map(({ card, body }) => ({ body, name: card.nameSize, isFirst: card.startMap || card.hasPeers })),
    )

    const cards = new Map<string, SceneRect>()
    drawn.forEach(({ id, card, body }, index) => {
      card.isNamed = isNamed[index]
      card.setBodySize(body.w, body.h)
      const { w, h, insetX, insetY } = card.measureCard()
      // The surface gives a card its least size, and a title that may be cut asks for next to none.
      card.set_size_request(w, h)
      this._offsets.set(id, { x: insetX, y: insetY })
      cards.set(id, { x: body.x - insetX, y: body.y - insetY, w, h })
    })

    const all = [...cards.values()]
    const view = look(cards)
    const surface = surfaceAround(all, view)
    this._origin = { x: -surface.x, y: -surface.y }
    this._drawn.clear()
    this._drawnCards.clear()
    const onSurface = (rect: SceneRect) => ({ ...rect, x: rect.x - surface.x, y: rect.y - surface.y })
    for (const { id, card, body } of drawn) {
      const rect = onSurface(cards.get(id) ?? body)
      this._surface.move(card, rect.x, rect.y)
      this._drawn.set(id, onSurface(body))
      this._drawnCards.set(id, rect)
    }

    const { y, h } = boundsOf(all)
    this._surfaceW = surface.w
    this._surfaceH = surface.h
    this._padBelow = surface.y + surface.h - y - h
    const at = onSurface(view)
    this._layoutBottomRoom(at.y + at.h)
    this._applyScroll(at.x, at.y)
    this._teleports.setZoom(this._zoom)
    this._teleports.setWorld(this._scenes, this._teleportData, this._drawn, this._drawnCards)
  }
}

GObject.type_ensure(AtlasCanvas.$gtype)
