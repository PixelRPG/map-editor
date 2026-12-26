import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { SheetPiece } from '@pixelrpg/engine'

import { SignalScope } from '../../utils/signal-scope.ts'
import type { StandingFigure } from '../cast/drawing-picture.ts'
import { type SheetGrid, spanRect } from '../editor/tile-sheet.geometry.ts'
import {
  aboveAt,
  PHONE_PIECE_HEIGHT,
  PIECE_HEIGHT,
  type PieceLayout,
  type PlacedPiece,
  placePiece,
} from './piece-canvas.geometry.ts'

/** A picture on its sheet, and who stands beside it. */
export interface ShownPiece {
  readonly texture: Gdk.Texture
  readonly grid: SheetGrid
  readonly piece: SheetPiece
  readonly hero: StandingFigure | null
}

export interface PieceCanvasSignals extends Gtk.Widget.SignalSignatures {
  /** The line is being moved: so many rows are above the hero. */
  'above-moved': (above: number) => void
  /** The line was let go. */
  'above-chosen': (above: number) => void
}

const LINE_WIDTH = 3
const HANDLE_SIZE = 14
/** So far from the line a finger still takes it; further away it scrolls the page. */
const REACH = 26

/** One picture of a sheet with the hero half behind it, and the line that says how much of it is above the hero. */
export class PieceCanvas extends Gtk.Widget {
  private _shown: ShownPiece | null = null
  private _above = 0
  private _room = PIECE_HEIGHT
  private _drag: Gtk.GestureDrag | null = null
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPieceCanvas',
        Signals: {
          'above-moved': { param_types: [GObject.TYPE_INT] },
          'above-chosen': { param_types: [GObject.TYPE_INT] },
        },
      },
      PieceCanvas,
    )
  }

  declare connect: GObject.SignalMethods<this, PieceCanvasSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, PieceCanvasSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, PieceCanvasSignals>['emit']

  showPiece(shown: ShownPiece | null): void {
    this._shown = shown
    this._above = shown?.piece.above ?? 0
    this.set_cursor(shown && shown.piece.rows > 1 ? Gdk.Cursor.new_from_name('ns-resize', null) : null)
    this.queue_resize()
    this.queue_draw()
  }

  /** On a phone the picture is smaller, for what lies below it. */
  setPhone(isPhone: boolean): void {
    this._room = isPhone ? PHONE_PIECE_HEIGHT : PIECE_HEIGHT
    this.queue_resize()
  }

  /** Put the line somewhere else, without telling anybody. */
  setAbove(above: number): void {
    if (above === this._above) return
    this._above = above
    this.queue_draw()
  }

  vfunc_map(): void {
    super.vfunc_map()
    if (!this._drag) {
      this._drag = new Gtk.GestureDrag()
      this.add_controller(this._drag)
    }
    let isMoving = false
    this._signals.connect(this._drag, 'drag-begin', (drag: Gtk.GestureDrag, _x: number, y: number) => {
      isMoving = this._isNearLine(y)
      if (isMoving) drag.set_state(Gtk.EventSequenceState.CLAIMED)
    })
    this._signals.connect(this._drag, 'drag-update', (drag: Gtk.GestureDrag, _dx: number, dy: number) => {
      if (isMoving) this._moveTo(drag, dy)
    })
    this._signals.connect(this._drag, 'drag-end', (drag: Gtk.GestureDrag, _dx: number, dy: number) => {
      if (!isMoving) return
      isMoving = false
      this._moveTo(drag, dy)
      this.emit('above-chosen', this._above)
    })
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const placed = this._placed()
    const size = !placed ? 0 : orientation === Gtk.Orientation.HORIZONTAL ? placed.width : placed.height
    return [size, size, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const [shown, placed] = [this._shown, this._placed()]
    if (!shown || !placed) return
    const { piece, grid } = shown
    this._drawRows(snapshot, placed, this._above, piece.rows)
    this._drawHero(snapshot, placed)
    this._drawRows(snapshot, placed, 0, this._above)
    if (piece.rows > 1) this._drawLine(snapshot, placed.y + this._above * grid.tileHeight * placed.scale)
  }

  private _drawRows(snapshot: Gtk.Snapshot, placed: PlacedPiece, from: number, to: number): void {
    const shown = this._shown
    if (!shown || from >= to) return
    const { texture, grid, piece } = shown
    const { scale } = placed
    // Tile by tile, so that the gaps between the tiles of a sheet do not show.
    for (let row = from; row < to; row++) {
      for (let col = 0; col < piece.columns; col++) {
        const cell = spanRect(grid, scale, { col: piece.col + col, row: piece.row + row, columns: 1, rows: 1 })
        if (!cell) continue
        const [x, y] = [placed.x + col * grid.tileWidth * scale, placed.y + row * grid.tileHeight * scale]
        snapshot.push_clip(rect(x, y, cell.width, cell.height))
        snapshot.append_scaled_texture(
          texture,
          scale < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST,
          rect(x - cell.x, y - cell.y, texture.get_width() * scale, texture.get_height() * scale),
        )
        snapshot.pop()
      }
    }
  }

  private _drawHero(snapshot: Gtk.Snapshot, { heroX, heroY, scale }: PlacedPiece): void {
    const hero = this._shown?.hero
    if (!hero) return
    const { texture, area, height } = hero
    const zoom = (height * scale) / area.height
    snapshot.push_clip(rect(heroX, heroY, area.width * zoom, height * scale))
    snapshot.append_scaled_texture(
      texture,
      zoom < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST,
      rect(heroX - area.x * zoom, heroY - area.y * zoom, texture.get_width() * zoom, texture.get_height() * zoom),
    )
    snapshot.pop()
  }

  private _drawLine(snapshot: Gtk.Snapshot, at: number): void {
    const accent = Adw.StyleManager.get_default().get_accent_color_rgba()
    const width = this.get_width()
    const y = Math.max(HANDLE_SIZE / 2, Math.min(at, this.get_height() - HANDLE_SIZE / 2))
    snapshot.append_color(accent, rect(0, y - LINE_WIDTH / 2, width, LINE_WIDTH))
    for (const x of [0, width - HANDLE_SIZE]) {
      const handle = new Gsk.RoundedRect()
      handle.init_from_rect(rect(x, y - HANDLE_SIZE / 2, HANDLE_SIZE, HANDLE_SIZE), HANDLE_SIZE / 2)
      snapshot.push_rounded_clip(handle)
      snapshot.append_color(accent, handle.bounds)
      snapshot.pop()
    }
  }

  private _isNearLine(y: number): boolean {
    const [shown, placed] = [this._shown, this._placed()]
    if (!shown || !placed || shown.piece.rows < 2) return false
    return Math.abs(y - placed.y - this._above * shown.grid.tileHeight * placed.scale) <= REACH
  }

  private _moveTo(drag: Gtk.GestureDrag, dy: number): void {
    const [layout, placed] = [this._layout(), this._placed()]
    if (!layout || !placed) return
    const above = aboveAt(drag.get_start_point()[2] + dy, placed, layout)
    if (above === this._above) return
    this.setAbove(above)
    this.emit('above-moved', above)
  }

  private _layout(): PieceLayout | null {
    if (!this._shown) return null
    const { piece, grid, hero } = this._shown
    const { tileWidth, tileHeight } = grid
    return {
      columns: piece.columns,
      rows: piece.rows,
      tileWidth,
      tileHeight,
      above: this._above,
      hero: hero && { width: (hero.area.width * hero.height) / hero.area.height, height: hero.height },
    }
  }

  private _placed(): PlacedPiece | null {
    const layout = this._layout()
    return layout && placePiece(layout, this._room)
  }
}

function rect(x: number, y: number, width: number, height: number): Graphene.Rect {
  return new Graphene.Rect().init(x, y, width, height)
}

GObject.type_ensure(PieceCanvas.$gtype)
