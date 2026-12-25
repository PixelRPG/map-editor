import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'

import { fitPicture, gridDimensions, type PictureFit, type SheetSlicing } from './sprite-set-import.model.ts'

export interface Area {
  x: number
  y: number
  width: number
  height: number
}

/**
 * A part of a sheet, drawn crisp, optionally with the lines it would be cut
 * along. The sheet import shows the whole picture, the other guesses and the
 * walking figure with it.
 */
export class SheetView extends Gtk.Widget {
  private _texture: Gdk.Texture | null = null
  private _area: Area | null = null
  private _lines: SheetSlicing | null = null
  /** Tallest the view asks to be. */
  private _maxHeight = 320
  private _minCell = 0

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgSheetView' }, SheetView)
  }

  /**
   * @param area the part of `texture` to show, `null` for all of it
   * @param lines how to cut it, `null` for no lines
   */
  setPicture(texture: Gdk.Texture | null, area: Area | null, lines: SheetSlicing | null): void {
    const resize = texture !== this._texture || area?.width !== this._area?.width || lines !== this._lines
    this._texture = texture
    this._area = area
    this._lines = lines
    if (resize) this.queue_resize()
    this.queue_draw()
  }

  /** How tall the view may get, and how small a cell before only a corner is shown. */
  setLimits(maxHeight: number, minCell = 0): void {
    this._maxHeight = maxHeight
    this._minCell = minCell
    this.queue_resize()
  }

  private _shown(): Area {
    return (
      this._area ?? { x: 0, y: 0, width: this._texture?.get_width() ?? 0, height: this._texture?.get_height() ?? 0 }
    )
  }

  private _fit(width: number, height: number): PictureFit {
    const cell = this._lines ? Math.min(this._lines.spriteWidth, this._lines.spriteHeight) : 0
    return fitPicture(this._shown(), { width, height }, { cell, minCell: this._minCell })
  }

  vfunc_get_request_mode(): Gtk.SizeRequestMode {
    return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH
  }

  vfunc_measure(orientation: Gtk.Orientation, forSize: number): [number, number, number, number] {
    if (!this._texture) return [0, 0, -1, -1]
    if (orientation === Gtk.Orientation.HORIZONTAL) {
      const fit = this._fit(Number.MAX_SAFE_INTEGER, this._maxHeight)
      return [0, Math.ceil(fit.width * fit.scale), -1, -1]
    }
    const fit = this._fit(forSize > 0 ? forSize : Number.MAX_SAFE_INTEGER, this._maxHeight)
    const height = Math.ceil(fit.height * fit.scale)
    return [height, height, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const texture = this._texture
    const width = this.get_width()
    const height = this.get_height()
    if (!texture || width <= 0 || height <= 0) return

    const area = this._shown()
    const fit = this._fit(width, height)
    const drawn = { width: fit.width * fit.scale, height: fit.height * fit.scale }
    const left = Math.floor((width - drawn.width) / 2)
    const top = Math.floor((height - drawn.height) / 2)

    snapshot.push_clip(rect(left, top, drawn.width, drawn.height))
    snapshot.append_scaled_texture(
      texture,
      fit.scale < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST,
      rect(
        left - area.x * fit.scale,
        top - area.y * fit.scale,
        texture.get_width() * fit.scale,
        texture.get_height() * fit.scale,
      ),
    )
    if (this._lines) this._drawLines(snapshot, this._lines, { left, top, ...drawn }, fit.scale)
    snapshot.pop()
  }

  /** A white and a black line side by side: one of them shows on any picture. */
  private _drawLines(
    snapshot: Gtk.Snapshot,
    lines: SheetSlicing,
    view: { left: number; top: number; width: number; height: number },
    scale: number,
  ): void {
    const texture = this._texture as Gdk.Texture
    const { columns, rows } = gridDimensions(texture.get_width(), texture.get_height(), lines)
    const spacing = lines.spacing ?? 0
    const margin = lines.margin ?? 0
    /** Where the cells of one direction start and end, on screen. */
    const edges = (count: number, size: number, length: number) => {
      const at = new Set<number>()
      for (let cell = 0; cell < count; cell++) {
        const start = margin + cell * (size + spacing)
        for (const edge of [start, start + size]) {
          // The last line stays inside the clip.
          if (edge * scale <= length + 0.5) at.add(Math.round(Math.min(edge * scale, length - 2)))
        }
      }
      return at
    }
    const white = rgba('rgba(255,255,255,0.9)')
    const black = rgba('rgba(0,0,0,0.75)')
    const gridWidth = Math.min(view.width, (margin + columns * (lines.spriteWidth + spacing) - spacing) * scale)
    const gridHeight = Math.min(view.height, (margin + rows * (lines.spriteHeight + spacing) - spacing) * scale)
    for (const x of edges(columns, lines.spriteWidth, view.width)) {
      snapshot.append_color(white, rect(view.left + x, view.top, 1, gridHeight))
      snapshot.append_color(black, rect(view.left + x + 1, view.top, 1, gridHeight))
    }
    for (const y of edges(rows, lines.spriteHeight, view.height)) {
      snapshot.append_color(white, rect(view.left, view.top + y, gridWidth, 1))
      snapshot.append_color(black, rect(view.left, view.top + y + 1, gridWidth, 1))
    }
  }
}

function rect(x: number, y: number, width: number, height: number): Graphene.Rect {
  const out = new Graphene.Rect()
  out.init(x, y, width, height)
  return out
}

function rgba(colour: string): Gdk.RGBA {
  const out = new Gdk.RGBA()
  out.parse(colour)
  return out
}

GObject.type_ensure(SheetView.$gtype)
