import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { type HatchSegment, type TileCollisionRef, wallHatchSegments } from '@pixelrpg/engine'

import type { GdkSprite } from '../../sprite/objects/GdkSprite.ts'
import { isMenuKey } from '../../utils/row-keys.ts'
import { scrollRectAlong } from '../../utils/scroll-into-view.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import { MovingTiles } from './moving-tiles.ts'
import type { SheetZoom } from './sheet-zoom.ts'
import {
  cellsOfPicture,
  firstIndexOfSpan,
  indicesOfSpan,
  nextPickable,
  picturesIn,
  pieceAt,
  type SheetFrame,
  type SheetGrid,
  type SheetRect,
  sheetScale,
  sheetSize,
  type SheetSpan,
  type SheetStampPick,
  spanBetween,
  spanOfIndex,
  spanRect,
  stepIndex,
  tileIndexAt,
} from './tile-sheet.geometry.ts'
import { TileStroke } from './tile-stroke.ts'
import { appendWallHatch, wallHatchColor } from './wall-hatch-draw.ts'

const ACCENT_FALLBACK = '#3584e4'
const ERROR_FALLBACK = '#e01b24'
const RING_WIDTH = 2
/** A frame is drawn heavier than the selection ring: it is the subject, not a cursor. */
const FRAME_WIDTH = 3
const RIM = new Gdk.RGBA({ red: 0.1, green: 0.1, blue: 0.1, alpha: 1 })
const LINE = new Gdk.RGBA({ red: 1, green: 1, blue: 1, alpha: 1 })

/** How much of the accent lies over a tile somebody marked: the picture stays to be known. */
const MARK_ALPHA = 0.4

/**
 * What a tap and a drag on the sheet take: a `block` of tiles for a brush, or `one` tile, whose properties
 * somebody wants to see. To `paint` is to say the same of every tile the drag goes over, see `tiles-painted`.
 */
export type SheetTakes = 'block' | 'one' | 'paint'

/**
 * A tileset drawn as the CONTIGUOUS picture it is — the forest's trees and
 * huts appear whole, instead of being cut into a wrapped grid of detached
 * swatches where a two-tile tree is two unrelated squares (REDESIGN §5.3).
 *
 * One `append_scaled_texture` lays the whole sheet down at an integer
 * factor with `NEAREST` ({@link SheetZoom} chooses another one), so there is no per-tile widget, no per-tile
 * paintable and no blur: a 32×32 tileset is one node, not 1024 of them.
 * The upscale is faithful to the source, margins and gutters included —
 * a tap in one of them arms nothing rather than the tile next to it.
 *
 * A tap picks a tile, or all of a picture that is more than one tile large,
 * however often. The right button, the menu key or a finger that holds picks just
 * the one tile. A pointer drag marquees a rectangle and picks the whole block as a stamp brush, which the pencil then lays from the
 * hovered tile. A finger's drag belongs to the scroller, so the sheet
 * still pans on a phone; a finger that HOLDS first marquees like a pointer.
 *
 * That is `takes` as `block`; it also takes only `one` tile, or is painted on.
 *
 * By keyboard the arrows go from tile to tile and Enter is a tap. Shift held with
 * the arrows is the mouse button held down: the block is picked when it is let go.
 *
 * Pure view: it renders the sheet it is given and emits what was picked.
 */
export class TileSheet extends Gtk.Widget {
  private _texture: Gdk.Texture | null = null
  private _grid: SheetGrid | null = null
  private _scale = 1
  /** Near and far, on a page that offers it; says with which factor a sheet opens. */
  zoom: SheetZoom | null = null
  /**
   * What the ring frames: a block, because the armed brush IS a block
   * (`TileStamp`, whose 1×1 case is a single tile). Keeping an index here
   * instead would mean a 3×2 pick showed a one-tile ring over a
   * six-tile brush.
   */
  private _selectedSpan: SheetSpan | null = null
  /** The live marquee while a pointer drag is in flight. */
  private _marquee: SheetSpan | null = null
  /** Blocks outlined because something is being placed on them. */
  private _frames: SheetFrame[] = []
  /** Tile the current drag started on; `null` once the sequence is void. */
  private _anchor: number | null = null
  private _touch = false
  /** The finger rested long enough: its drag marquees instead of panning. */
  private _held = false
  private _drag: Gtk.GestureDrag | null = null
  private _hold: Gtk.GestureLongPress | null = null
  private _secondary: Gtk.GestureClick | null = null
  private _signals = new SignalScope()
  /** Tile index → what that tile blocks, for the "Show walls" hatch. */
  private _collision: ReadonlyMap<number, TileCollisionRef> | null = null
  private _showWalls = false
  private _moving: MovingTiles | null = null
  /** The pictures that are more than one tile large. */
  private _pieces: readonly SheetSpan[] = []
  private _takes: SheetTakes = 'block'
  private _isTileAlone = false
  private _stroke: TileStroke | null = null
  /** Where the drag in flight began, in px. */
  private _strokeFrom: { readonly x: number; readonly y: number } | null = null
  /** Tiles that lie under the accent, while a host collects them or shows which ones are something. */
  private _marked: ReadonlySet<number> = new Set()
  /** Enter is held down: a wall would come and go. */
  private _isKeyDown = false
  /** What somebody searched for; everything else is drawn pale. */
  private _found: ReadonlySet<number> | null = null

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgTileSheet',
        Properties: {
          // Bound in Blueprint to the "Show walls" toggle next to the
          // sheet, so the host never has to reach for an action group:
          // `show-walls: bind walls_toggle.active`.
          'show-walls': GObject.ParamSpec.boolean(
            'show-walls',
            'Show Walls',
            'Whether blocking shapes are hatched over the sheet',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
        Signals: {
          'tile-selected': { param_types: [GObject.TYPE_INT] },
          // A pick wider than one tile, emitted RIGHT AFTER
          // `tile-selected` carries its anchor. The pair is ordered, not
          // parallel: `tile-selected` always says which tile was picked
          // (the chip, the recent strip and a single-tile brush need
          // nothing else), and this one then widens that pick to the
          // whole block. A host that ignores it keeps today's behaviour.
          'stamp-selected': { param_types: [GObject.TYPE_JSOBJECT] },
          // `takes` is `paint` only: the tiles of one finished stroke, in the order of the way.
          'tiles-painted': { param_types: [GObject.TYPE_JSOBJECT] },
          // `pickOne` only: the arrow keys moved the ring to this tile.
          'cursor-moved': { param_types: [GObject.TYPE_INT] },
        },
      },
      TileSheet,
    )
  }

  declare connect: GObject.SignalMethods<this, TileSheetSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, TileSheetSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, TileSheetSignals>['emit']

  /** The tile the arrow keys are on; `null` before the first one. */
  private _cursor: number | null = null
  /** Where Shift and the arrows began to mark; `null` while they do not. */
  private _markedFrom: number | null = null
  private _describe: (index: number) => string | null = () => null

  private _pickOne: boolean
  /** `pickOne` only: which tiles may be picked. */
  private _isPickable: (index: number) => boolean = isAnyTile
  private _keys: Gtk.EventControllerKey | null = null

  /**
   * `pickOne` makes the sheet a chooser of exactly one tile: no marquee, and
   * the arrow keys move the ring itself.
   */
  constructor({ pickOne = false }: { pickOne?: boolean } = {}) {
    super({
      halign: Gtk.Align.START,
      valign: Gtk.Align.START,
      focusable: true,
      accessibleRole: Gtk.AccessibleRole.GROUP,
    })
    this._pickOne = pickOne
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._moveOrStand()
    const drag = this._ensureDragGesture()
    this._signals.connect(drag, 'drag-begin', (g: Gtk.GestureDrag, x: number, y: number) => this._onDragBegin(g, x, y))
    this._signals.connect(drag, 'drag-update', (_g: Gtk.GestureDrag, dx: number, dy: number) =>
      this._onDragUpdate(dx, dy),
    )
    this._signals.connect(drag, 'drag-end', (_g: Gtk.GestureDrag, dx: number, dy: number) => this._onDragEnd(dx, dy))
    // The scroller's own pan gesture claims a touch sequence once it
    // passes the drag threshold, which cancels this one — that is how a
    // flick pans instead of painting. Clearing the anchor here is what
    // keeps the cancelled sequence from still picking a tile.
    this._signals.connect(drag, 'cancel', () => this._clearDrag())
    this._wireKeys()
    if (this._pickOne) return
    this._hold ??= this._addHoldGesture()
    this._signals.connect(this._hold, 'pressed', () => this._onHold())
    this._secondary ??= this._addSecondaryGesture()
    this._signals.connect(this._secondary, 'pressed', (_g: Gtk.GestureClick, _n: number, x: number, y: number) => {
      if (this._grid) this._takeOne(tileIndexAt(this._grid, this._scale, x, y))
    })
  }

  private _wireKeys(): void {
    if (!this._keys) {
      this._keys = new Gtk.EventControllerKey()
      this.add_controller(this._keys)
    }
    this._signals.connect(
      this._keys,
      'key-pressed',
      (_c: Gtk.EventControllerKey, keyval: number, _code: number, state: Gdk.ModifierType) =>
        this._onKey(keyval, state),
    )
    this._signals.connect(this._keys, 'key-released', (_c: Gtk.EventControllerKey, keyval: number) => {
      this._isKeyDown = false
      if (keyval === Gdk.KEY_Shift_L || keyval === Gdk.KEY_Shift_R) this._takeMarked()
    })
    this._signals.connect(this, 'notify::has-focus', () => {
      this._forgetMarked()
      this._isKeyDown = false
      if (this._grid) this._cursor ??= firstIndexOfSpan(this._grid, this._selectedSpan) ?? 0
      this.queue_draw()
    })
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    this._moving?.end()
    this._forgetMarked()
    this._clearDrag()
    super.vfunc_unmap()
  }

  /** Tiles `isPickable` refuses are passed over by the arrow keys, and a press on one does nothing. `null` refuses none. */
  setPickable(isPickable: ((index: number) => boolean) | null): void {
    this._isPickable = isPickable ?? isAnyTile
  }

  /** What a screen reader says for a tile beside its place; `null` for one without a word. */
  setWords(describe: (index: number) => string | null): void {
    this._describe = describe
  }

  /** See {@link SheetTakes}. A sheet that is painted on has no picked tile: the ring would name another one. */
  set takes(value: SheetTakes) {
    if (this._takes === value) return
    this._takes = value
    this._forgetMarked()
    this._clearDrag()
    this.clearSelection()
  }

  /** Lay the accent over all of `tiles`. */
  markTiles(tiles: Iterable<number>): void {
    this._marked = new Set(tiles)
    this.queue_draw()
  }

  /** The sheet's tile grid, or `null` while no tileset is loaded. */
  get grid(): SheetGrid | null {
    return this._grid
  }

  /** The factor the sheet is drawn at: a whole one, or a part of one where all of it is to be seen. */
  get scale(): number {
    return this._scale
  }

  set scale(value: number) {
    if (this._scale === value) return
    this._scale = value
    this.queue_resize()
    this.queue_draw()
  }

  get showWalls(): boolean {
    return this._showWalls ?? false
  }

  set showWalls(value: boolean) {
    if (this._showWalls === value) return
    this._showWalls = value
    this.notify('show-walls')
    this._moveOrStand()
    this.queue_draw()
  }

  /**
   * What each tile blocks, keyed by tile index — only read while
   * {@link showWalls} is on.
   *
   * Walkable tiles may be left out entirely; the host passes whatever
   * its sprite definitions say and {@link wallRectsOf} decides what is
   * actually hatched, so the two can never disagree.
   */
  setCollision(collision: ReadonlyMap<number, TileCollisionRef> | null): void {
    this._collision = collision
    if (this._showWalls) this.queue_draw()
  }

  /**
   * Show `texture` laid out on `grid`. Passing `null` for either empties
   * the sheet — the host swaps in its own "no tiles yet" state.
   */
  setSheet(texture: Gdk.Texture | null, grid: SheetGrid | null): void {
    this._moving?.end()
    this._moving = null
    this._texture = texture
    this._grid = grid
    this._scale = grid ? (this.zoom?.scaleFor(grid) ?? sheetScale(grid.tileWidth, grid.tileHeight)) : 1
    this._selectedSpan = null
    this._cursor = null
    this._markedFrom = null
    // A frame describes a block of THIS sheet; keeping it across a swap
    // would outline whatever happens to sit at those coordinates next.
    this._frames = []
    this._found = null
    this._marked = new Set()
    this._clearDrag()
    this.queue_resize()
    this.queue_draw()
  }

  /**
   * The sheet that is shown as it is now: somebody drew on it, or let a picture on it move. What is picked and marked
   * stays. Of `sprites`, one for each tile in their order, those that move do so here as well.
   */
  setPictures(texture: Gdk.Texture, grid: SheetGrid, sprites: readonly GdkSprite[]): void {
    this._moving?.end()
    this._texture = texture
    // It may have got a row more.
    this._grid = grid
    this.queue_resize()
    const rectOf = (index: number) =>
      this._grid ? spanRect(this._grid, this._scale, spanOfIndex(this._grid, index)) : null
    this._moving = new MovingTiles(this, texture, sprites, rectOf)
    this._moveOrStand()
    this.queue_draw()
  }

  /**
   * Under a search or the walls the pictures stand still: whoever searches looks at what is pale, and the walls would
   * be painted anew with each step, which takes more of the computer than all the pictures do.
   */
  private _moveOrStand(): void {
    if (this.get_mapped() && !this._found && !this._showWalls) this._moving?.begin()
    else this._moving?.end()
  }

  /**
   * Outline these blocks on the sheet (see {@link SheetFrame}). Passing
   * an empty list clears them.
   *
   * Frames are state the HOST owns: the sheet draws where a block is,
   * it does not decide where a block goes. That keeps the placement
   * arithmetic — which part, which cell, does it overlap — in the
   * dialog's testable model instead of inside a snapshot method.
   */
  setFrames(frames: readonly SheetFrame[]): void {
    this._frames = [...frames]
    this.queue_draw()
  }

  /** Draw everything pale but the pictures these tiles are in; `null` draws all of the sheet as it is. */
  setFound(found: ReadonlySet<number> | null): void {
    this._found = found
    this._moveOrStand()
    this.queue_draw()
  }

  /** Which tiles belong together, so that a tap takes a tall tree whole, and a search finds all of it. */
  setPieces(pieces: readonly SheetSpan[]): void {
    this._pieces = pieces
    if (this._found) this.queue_draw()
  }

  /** All tiles of the picture the tile at `index` is a part of, itself among them. */
  cellsOfPicture(index: number): readonly number[] {
    return this._grid ? cellsOfPicture(this._grid, this._pieces, index) : []
  }

  /** The picture the tile at `index` is a part of, `null` where that is the one tile. */
  pieceAt(index: number): SheetSpan | null {
    return this._grid ? pieceAt(this._grid, this._pieces, index) : null
  }

  /** `cells` with every picture counted once, by its first tile; whole pictures or walls before the rest where `first` says so. */
  picturesIn(cells: ReadonlySet<number>, first: 'whole' | 'walls' | null = null): readonly number[] {
    const isFirst = (cell: number, isWhole: boolean) =>
      first === 'whole' ? isWhole : first === 'walls' && this._collision?.has(cell) === true
    return this._grid ? picturesIn(this._grid, this._pieces, cells, isFirst) : []
  }

  /** Whether the last tile was taken as itself: by the right button, the menu key or a finger that held. */
  get isTileAlone(): boolean {
    return this._isTileAlone
  }

  /** The block that is ringed. */
  get selectedSpan(): SheetSpan | null {
    return this._selectedSpan
  }

  /** Ring the tile at `index` without emitting. Off-grid clears the ring. */
  selectTile(index: number): void {
    this.selectStamp(this._grid ? spanOfIndex(this._grid, index) : null)
  }

  /**
   * Ring a whole block without emitting — the echo path for a host that
   * armed a stamp, so the sheet shows the brush it actually holds.
   */
  selectStamp(span: SheetSpan | null): void {
    const next = span && this._grid && firstIndexOfSpan(this._grid, span) !== null ? span : null
    if (sameSpan(next, this._selectedSpan)) return
    this._selectedSpan = next
    this.queue_draw()
  }

  /**
   * Where `span` sits in this widget's own coordinates, for a host that
   * wants to pan it into view. `null` before a sheet is set, and for a
   * span this grid has no room for.
   *
   * The scale is the sheet's business — a caller that computed the rect
   * from the grid alone would have to know the upscale too, and would be
   * wrong the moment {@link SHEET_TARGET_TILE} changes.
   */
  rectOfSpan(span: SheetSpan | null): SheetRect | null {
    return this._grid ? spanRect(this._grid, this._scale, span) : null
  }

  /** The tile the keys are on, else what is picked, in this widget's own coordinates. */
  rectOfCursor(): SheetRect | null {
    const cursor = this._grid && this._cursor !== null ? spanOfIndex(this._grid, this._cursor) : null
    return this.rectOfSpan(cursor ?? this._selectedSpan)
  }

  clearSelection(): void {
    if (this._selectedSpan === null) return
    this._selectedSpan = null
    this.queue_draw()
  }

  vfunc_measure(orientation: Gtk.Orientation, _forSize: number): [number, number, number, number] {
    if (!this._grid) return [0, 0, -1, -1]
    const [width, height] = sheetSize(this._grid, this._scale)
    // Minimum == natural: the sheet is never squeezed, it is panned. The
    // scroller's own `min-content-*` decides how much of it is on screen.
    const size = orientation === Gtk.Orientation.HORIZONTAL ? width : height
    return [size, size, -1, -1]
  }

  private get _filter(): Gsk.ScalingFilter {
    return this._scale < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const texture = this._texture
    const grid = this._grid
    if (!texture || !grid) return

    const [width, height] = sheetSize(grid, this._scale)
    const dest = new Graphene.Rect()
    dest.init(0, 0, width, height)
    if (!this._moving?.snapshot(snapshot, dest, this._filter))
      snapshot.append_scaled_texture(texture, this._filter, dest)

    this._snapshotFound(snapshot, grid, texture, dest)

    // Over the artwork, under the selection ring: the hatch is about the
    // tiles, the ring is about the tool.
    this._snapshotWalls(snapshot, grid)
    this._snapshotMarks(snapshot, grid)
    this._snapshotFrames(snapshot, grid)

    const accent = this._accentColor()
    // The marquee wins while a drag is in flight: it is what the release
    // will act on, and showing the old ring next to it would read as two
    // selections.
    const span = this._marquee ?? this._selectedSpan
    const ring = spanRect(grid, this._scale, span)
    if (ring) this._drawPicked(snapshot, ring, accent)
    this._snapshotCursor(snapshot, grid)
  }

  /** The accent between a dark and a white line: it gets lost on neither a blue tile nor a dark one. */
  private _drawPicked(snapshot: Gtk.Snapshot, at: SheetRect, accent: Gdk.RGBA): void {
    this._drawRing(snapshot, around(at, 1), RIM, 1)
    this._drawRing(snapshot, at, accent)
    this._drawRing(snapshot, around(at, -RING_WIDTH), LINE, 1)
  }

  private _snapshotMarks(snapshot: Gtk.Snapshot, grid: SheetGrid): void {
    const marked = new Set([...this._marked, ...(this._stroke?.tiles ?? [])])
    if (marked.size === 0) return
    const colour = this._accentColor().copy()
    colour.alpha = MARK_ALPHA
    for (const index of marked) {
      const cell = spanRect(grid, this._scale, spanOfIndex(grid, index))
      if (!cell) continue
      const rect = new Graphene.Rect()
      rect.init(cell.x, cell.y, cell.width, cell.height)
      snapshot.append_color(colour, rect)
      this._drawRing(snapshot, cell, this._accentColor(), 1)
    }
  }

  /** Around the ring, in the colour of text: it says where the keys are, not what is picked. */
  private _snapshotCursor(snapshot: Gtk.Snapshot, grid: SheetGrid): void {
    if (this._pickOne || this._cursor === null || !this.has_visible_focus()) return
    const at = spanRect(grid, this._scale, spanOfIndex(grid, this._cursor))
    if (!at) return
    this._drawRing(snapshot, around(at, RING_WIDTH), this._namedColor('window_bg_color', '#ffffff'))
    this._drawRing(snapshot, around(at, 2 * RING_WIDTH), this._namedColor('window_fg_color', '#000000'))
  }

  /** Pale over the whole sheet, and the found tiles once more on top. */
  private _snapshotFound(snapshot: Gtk.Snapshot, grid: SheetGrid, texture: Gdk.Texture, dest: Graphene.Rect): void {
    if (!this._found) return
    const pale = this._namedColor('window_bg_color', '#ffffff').copy()
    pale.alpha = 0.8
    snapshot.append_color(pale, dest)
    // One tile may be all that has the word, as the door of a house.
    for (const index of new Set([...this._found].flatMap((cell) => this.cellsOfPicture(cell)))) {
      const cell = spanRect(grid, this._scale, spanOfIndex(grid, index))
      if (!cell) continue
      const clip = new Graphene.Rect()
      clip.init(cell.x, cell.y, cell.width, cell.height)
      snapshot.push_clip(clip)
      snapshot.append_scaled_texture(texture, this._filter, dest)
      snapshot.pop()
    }
  }

  /**
   * Hatch every blocking tile in ONE pass over the whole sheet.
   *
   * The segments of all tiles go into a single stroke, which is both
   * cheap and the reason the hatch reads as continuous: the geometry is
   * phased on this widget's origin, so two blocked neighbours line up
   * instead of meeting at a seam.
   */
  private _snapshotWalls(snapshot: Gtk.Snapshot, grid: SheetGrid): void {
    const collision = this._collision
    if (!this._showWalls || !collision || collision.size === 0) return

    const segments: HatchSegment[] = []
    for (const [index, ref] of collision) {
      const cell = spanRect(grid, this._scale, spanOfIndex(grid, index))
      if (!cell) continue
      segments.push(...wallHatchSegments(ref, grid.tileWidth, grid.tileHeight, cell))
    }
    appendWallHatch(snapshot, segments, wallHatchColor(this))
  }

  /**
   * Outline every block something is being placed on.
   *
   * Drawn in `idle → active` order so the part a tap would move is on
   * top where two parts touch — which is exactly the case the author is
   * looking at when nudging one of them.
   */
  private _snapshotFrames(snapshot: Gtk.Snapshot, grid: SheetGrid): void {
    if (this._frames.length === 0) return
    const colors: Record<SheetFrame['tone'], Gdk.RGBA> = {
      idle: this._dimAccent(),
      error: this._namedColor('error_color', ERROR_FALLBACK),
      active: this._accentColor(),
    }
    for (const tone of ['idle', 'error', 'active'] as const) {
      for (const frame of this._frames) {
        if (frame.tone !== tone) continue
        const rect = spanRect(grid, this._scale, frame.span)
        if (rect) this._drawRing(snapshot, rect, colors[tone], FRAME_WIDTH)
      }
    }
  }

  private _drawRing(snapshot: Gtk.Snapshot, rect: SheetRect, color: Gdk.RGBA, width = RING_WIDTH): void {
    const frame = new Graphene.Rect()
    frame.init(rect.x, rect.y, rect.width, rect.height)
    const rounded = new Gsk.RoundedRect()
    rounded.init_from_rect(frame, 1)
    const w = width
    snapshot.append_border(rounded, [w, w, w, w], [color, color, color, color])
  }

  private _accentColor(): Gdk.RGBA {
    return this._namedColor('accent_bg_color', ACCENT_FALLBACK)
  }

  /** The accent at half alpha — the parts a tap would NOT move. */
  private _dimAccent(): Gdk.RGBA {
    const accent = this._accentColor()
    const dim = new Gdk.RGBA()
    dim.red = accent.red
    dim.green = accent.green
    dim.blue = accent.blue
    dim.alpha = accent.alpha * 0.45
    return dim
  }

  private _namedColor(name: string, fallback: string): Gdk.RGBA {
    try {
      const [found, color] = this.get_style_context().lookup_color(name)
      if (found) return color
    } catch {
      // GTK4 deprecation may turn lookup_color into a no-op; fall back.
    }
    const rgba = new Gdk.RGBA()
    rgba.parse(fallback)
    return rgba
  }

  /**
   * Created once and kept; `vfunc_unmap` releases its handlers, not the
   * controller (the pattern of {@link AtlasCanvas}).
   */
  private _ensureDragGesture(): Gtk.GestureDrag {
    if (this._drag) return this._drag
    const drag = new Gtk.GestureDrag()
    this.add_controller(drag)
    this._drag = drag
    return drag
  }

  private _addHoldGesture(): Gtk.GestureLongPress {
    const hold = new Gtk.GestureLongPress({ touchOnly: true })
    this.add_controller(hold)
    return hold
  }

  private _addSecondaryGesture(): Gtk.GestureClick {
    const secondary = new Gtk.GestureClick({ button: Gdk.BUTTON_SECONDARY })
    this.add_controller(secondary)
    return secondary
  }

  /** Just this tile, also where it is a part of a larger picture. */
  private _takeOne(index: number | null): void {
    if (index === null || !this._grid || this._takes === 'paint') return
    this._forgetMarked()
    this._cursor = index
    this._take(spanOfIndex(this._grid, index), index, false)
  }

  private _onKey(keyval: number, state: Gdk.ModifierType): boolean {
    const grid = this._grid
    if (!grid || state & OTHER_MODIFIERS) return false
    if (!this._pickOne && isMenuKey(keyval, state & Gdk.ModifierType.SHIFT_MASK)) {
      this._takeOne(this._cursor)
      return true
    }
    const current = this._pickOne ? firstIndexOfSpan(grid, this._selectedSpan) : this._cursor
    if (keyval === Gdk.KEY_Return || keyval === Gdk.KEY_KP_Enter || keyval === Gdk.KEY_space) {
      if (current === null) return true
      if (this._takes === 'paint') {
        if (this._isKeyDown) return true
        this._isKeyDown = true
      }
      if (this._takes === 'paint' && this._markedFrom === null) this.emit('tiles-painted', [current])
      else if (this._markedFrom !== null) this._takeMarked()
      else if (!this._pickOne) this._take(spanOfIndex(grid, current), current, true)
      else if (this._isPickable(current)) this.emit('tile-selected', current)
      return true
    }
    const step = ARROW_STEPS.get(keyval)
    if (!step) return false
    const next = this._pickOne
      ? nextPickable(grid, current, step, this._isPickable)
      : this._goBy(grid, step, (state & Gdk.ModifierType.SHIFT_MASK) !== 0)
    if (next === null) return true
    if (this._pickOne) this.selectTile(next)
    const at = spanOfIndex(grid, next)
    const rect = spanRect(grid, this._scale, at)
    if (rect) scrollRectAlong(this, rect)
    if (!this._pickOne && at) this._say(next, at)
    this.emit('cursor-moved', next)
    return true
  }

  /** The keys begin at the picked tile, else at the first one. */
  private _goBy(grid: SheetGrid, step: readonly [number, number], isMarking: boolean): number {
    const from = this._cursor ?? firstIndexOfSpan(grid, this._selectedSpan) ?? 0
    const next = stepIndex(grid, from, ...step)
    this._cursor = next
    if (isMarking && this._takes !== 'one') {
      this._markedFrom ??= from
      this._marquee = spanBetween(grid, this._markedFrom, next)
    } else this._forgetMarked()
    this.queue_draw()
    return next
  }

  private _say(index: number, { col, row }: SheetSpan): void {
    const words = this._describe(index)
    const place = `${col + 1}, ${row + 1}`
    // Translators: said by a screen reader of a tile that is one of those somebody collected or that are bridges.
    const said = [words, this._marked.has(index) ? _('marked') : null].filter(Boolean).join(', ')
    this.announce(said ? `${place}: ${said}` : place, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  /** Shift was let go: the block between is the brush. */
  private _takeMarked(): void {
    const [from, marked] = [this._markedFrom, this._marquee]
    if (from === null) return
    this._forgetMarked()
    if (this._takes !== 'paint') this._take(marked, from, false)
    else if (marked && this._grid) this.emit('tiles-painted', indicesOfSpan(this._grid, marked))
  }

  private _forgetMarked(): void {
    if (this._markedFrom === null) return
    this._markedFrom = null
    this._clearDrag()
  }

  private _onDragBegin(gesture: Gtk.GestureDrag, x: number, y: number): void {
    this._touch = gesture.get_current_event_device()?.get_source() === Gdk.InputSource.TOUCHSCREEN
    this._held = false
    this._anchor = this._grid ? tileIndexAt(this._grid, this._scale, x, y) : null
    this._marquee = null
    // A finger has to hold first: until then it may be on its way through the sheet.
    this._strokeFrom = { x, y }
    if (!this._touch) this._beginStroke()
    // The side panel moves the window when an empty part of it is dragged.
    // Also in the gaps between two tiles, where a drag marks nothing.
    if (!this._touch) gesture.set_state(Gtk.EventSequenceState.CLAIMED)
  }

  /** Take the finger from the scroller, and show at once that it now marks tiles. */
  private _onHold(): void {
    if (!this._touch || this._anchor === null || !this._grid) return
    this._held = true
    // It says which tile is meant. The sheet can still be moved.
    if (this._takes === 'one') return
    this._drag?.set_state(Gtk.EventSequenceState.CLAIMED)
    if (this._takes === 'paint') this._beginStroke()
    else this._marquee = spanOfIndex(this._grid, this._anchor)
    this.queue_draw()
  }

  private _beginStroke(): void {
    const grid = this._grid
    if (this._takes !== 'paint' || !grid || !this._strokeFrom) return
    this._stroke = new TileStroke(this._strokeFrom, (x, y) => tileIndexAt(grid, this._scale, x, y))
    this.queue_draw()
  }

  /** Whether the drag in flight marks tiles rather than being a tap or a pan. */
  private get _marks(): boolean {
    return !this._pickOne && this._takes === 'block' && (!this._touch || this._held)
  }

  private _onDragUpdate(dx: number, dy: number): void {
    if (this._stroke) {
      this._stroke.moveBy(dx, dy)
      this.queue_draw()
      return
    }
    if (!this._marks || this._anchor === null || !this._grid) return
    const next = this._spanTo(this._anchor, dx, dy)
    if (sameSpan(next, this._marquee)) return
    this._marquee = next
    this.queue_draw()
  }

  private _onDragEnd(dx: number, dy: number): void {
    const grid = this._grid
    const anchor = this._anchor
    const marks = this._marks
    const isHeld = this._held
    this._stroke?.moveBy(dx, dy)
    const stroke = this._stroke?.tiles
    this._clearDrag()
    if (!grid) return
    if (this._takes === 'paint') {
      // A finger that did not hold tapped one tile.
      const tiles = stroke ?? (anchor === null ? [] : [anchor])
      if (tiles.length > 0) this.emit('tiles-painted', [...tiles])
      this._cursor = tiles.at(-1) ?? this._cursor
      return
    }
    if (anchor === null) return
    // A finger that did not hold never travelled (the scroller would have
    // claimed it and cancelled this gesture), so it is a tap on the anchor.
    const marked = (marks ? this._spanTo(anchor, dx, dy) : null) ?? spanOfIndex(grid, anchor)
    this._cursor = anchor
    this._take(marked, anchor, !this._pickOne && !isHeld && marked?.columns === 1 && marked.rows === 1)
  }

  /** Pick a block; a tap on a picture that is larger than its tile takes all of it, and the second one the tile. */
  private _take(marked: SheetSpan | null, anchor: number, isTap: boolean): void {
    const grid = this._grid
    if (!grid) return
    const span = (isTap && this._takes === 'block' && this.pieceAt(anchor)) || marked
    const index = firstIndexOfSpan(grid, span)
    if (index === null || !span) return
    if (this._pickOne && !this._isPickable(index)) return
    this._isTileAlone = !isTap
    this.selectStamp(span)
    this.emit('tile-selected', index)
    // Only a real block needs the second signal: a 1×1 pick is already
    // fully described by its anchor, and a host that re-armed it as a
    // stamp would write the same brush twice.
    if (span.columns > 1 || span.rows > 1) {
      this.emit('stamp-selected', { span, indices: indicesOfSpan(grid, span) } satisfies SheetStampPick)
    }
  }

  /**
   * The block from `anchor` to the drag's current offset, if both are on
   * tiles.
   *
   * The anchor is a PARAMETER, not `this._anchor`: reading it from the
   * field made the measurement silently depend on whether `_clearDrag`
   * had already run, and a release that measured afterwards always
   * collapsed to a single cell.
   */
  private _spanTo(anchor: number, dx: number, dy: number): SheetSpan | null {
    const grid = this._grid
    if (!grid) return null
    const start = spanOfIndex(grid, anchor)
    if (!start) return null
    const origin = spanRect(grid, this._scale, start)
    if (!origin) return null
    // Measure from the anchor tile's centre so the drag's own start
    // position inside that tile cannot shift the rectangle by one cell.
    const to = tileIndexAt(grid, this._scale, origin.x + origin.width / 2 + dx, origin.y + origin.height / 2 + dy)
    return to === null ? start : spanBetween(grid, anchor, to)
  }

  private _clearDrag(): void {
    this._anchor = null
    this._touch = false
    this._held = false
    this._strokeFrom = null
    const isShown = this._marquee !== null || this._stroke !== null
    this._stroke = null
    if (!isShown) return
    this._marquee = null
    this.queue_draw()
  }
}

/**
 * Typed view of the signals {@link TileSheet} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 */
export interface TileSheetSignals extends Gtk.Widget.SignalSignatures {
  'tile-selected': (tileId: number) => void
  'stamp-selected': (pick: SheetStampPick) => void
  'tiles-painted': (tileIds: number[]) => void
  'cursor-moved': (tileId: number) => void
}

const OTHER_MODIFIERS = Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK | Gdk.ModifierType.SUPER_MASK

const ARROW_STEPS: ReadonlyMap<number, readonly [number, number]> = new Map([
  [Gdk.KEY_Left, [-1, 0]],
  [Gdk.KEY_Right, [1, 0]],
  [Gdk.KEY_Up, [0, -1]],
  [Gdk.KEY_Down, [0, 1]],
])

function around({ x, y, width, height }: SheetRect, by: number): SheetRect {
  return { x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by }
}

function sameSpan(a: SheetSpan | null, b: SheetSpan | null): boolean {
  if (!a || !b) return a === b
  return a.col === b.col && a.row === b.row && a.columns === b.columns && a.rows === b.rows
}

function isAnyTile(): boolean {
  return true
}

GObject.type_ensure(TileSheet.$gtype)
