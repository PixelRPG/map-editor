import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import type { StandingFigure } from '../cast/drawing-picture.ts'
import { drawPart, type PicturePart, partOf } from './picture-part.ts'

/**
 * Three by three cells of a map, row by row, with what lies on each from below; `null` is the picture somebody
 * draws, in the middle one.
 */
export type CellsAround = readonly (readonly (PicturePart | null)[])[]

/** What of the game stands around a picture somebody draws. */
export interface GameAround {
  /** How large a tile is, in pixels. */
  readonly tile: { readonly width: number; readonly height: number }
  /** What one walks on; `null` for a game without: then there is a meadow. */
  readonly ground: PicturePart | null
  readonly hero: StandingFigure | null
  /** The place the picture is for, when it is for one alone; it is shown there then. */
  readonly cells?: CellsAround
}

const COLUMNS = 4
const ROWS = 2
/** A tile of ground lies this often beside and below itself, so that one sees whether its edges fit. */
const TIMES = 3

/**
 * The picture as it stands in the game, on its ground beside its hero, all of them as large as they are to each other;
 * a tile of ground as it lies there, side by side with itself; and one for a single place of a map in that place.
 */
export class InGameView extends Gtk.Widget {
  private _around: GameAround = { tile: { width: 16, height: 16 }, ground: null, hero: null }
  private _picture: PicturePart | null = null
  private _below: PicturePart | null = null
  private _scale = 2
  private _isGround = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgInGameView',
        Properties: {
          // How large a pixel of the game is, for tiles of 16 px; larger tiles get as much room.
          scale: GObject.ParamSpec.int('scale', null, null, GObject.ParamFlags.READWRITE, 1, 8, 2),
        },
      },
      InGameView,
    )
  }

  constructor(params: Partial<Gtk.Widget.ConstructorProps> = {}) {
    super({
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.CENTER,
      overflow: Gtk.Overflow.HIDDEN,
      accessibleRole: Gtk.AccessibleRole.IMG,
      cssClasses: ['in-game-view'],
      ...params,
    })
  }

  get scale(): number {
    return this._scale ?? 2
  }

  set scale(scale: number) {
    if (this._scale === scale) return
    this._scale = scale
    this.notify('scale')
    this.queue_resize()
  }

  setAround(around: GameAround): void {
    this._around = around
    this.queue_resize()
  }

  setPicture(picture: Picture): void {
    this._picture = partOf(picture)
    this.queue_draw()
  }

  /** Whether the picture is ground and lies side by side with itself. */
  setGround(isGround: boolean): void {
    this._isGround = isGround
    this.queue_resize()
  }

  /** What the picture is worn on. */
  setBelow(picture: Picture | null): void {
    this._below = picture && partOf(picture)
    this.queue_draw()
  }

  private get _isTiled(): boolean {
    return this._isGround || this._around.cells !== undefined
  }

  private get _pixel(): number {
    return Math.max(1, Math.round((this.scale * 16) / this._around.tile.width))
  }

  /** A tile of ground may be larger than those of the start map. */
  private get _cell(): { readonly width: number; readonly height: number } {
    return (this._isTiled && this._picture?.area) || this._around.tile
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const isAcross = orientation === Gtk.Orientation.HORIZONTAL
    const { width, height } = this._cell
    const [columns, rows] = this._isTiled ? [TIMES, TIMES] : [COLUMNS, ROWS]
    const size = isAcross ? columns * width : rows * height
    return [size * this._pixel, size * this._pixel, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const { tile, ground, hero } = this._around
    const [pixel, width, height] = [this._pixel, this.get_width(), this.get_height()]
    if (this._isTiled) {
      this._drawCells(snapshot)
      return
    }
    if (ground) {
      const cell = new Graphene.Rect().init(0, 0, tile.width * pixel, tile.height * pixel)
      snapshot.push_repeat(new Graphene.Rect().init(0, 0, width, height), cell)
      drawPart(snapshot, ground, 0, 0, (tile.width * pixel) / ground.area.width)
      snapshot.pop()
    }
    // Both stand on one line, a little above the lower edge.
    const floor = height - Math.round(tile.height * 0.4) * pixel
    for (const part of [this._below, this._picture]) {
      if (part) drawPart(snapshot, part, tile.width * 0.5 * pixel, floor - part.area.height * pixel, pixel)
    }
    if (!hero) return
    const zoom = (hero.height * pixel) / hero.area.height
    const left = width - tile.width * 0.5 * pixel - hero.area.width * zoom
    drawPart(snapshot, hero, left, floor - hero.height * pixel, zoom)
  }

  private _drawCells(snapshot: Gtk.Snapshot): void {
    const { width, height } = this._cell
    for (let at = 0; at < TIMES * TIMES; at++) {
      const [x, y] = [(at % TIMES) * width * this._pixel, Math.floor(at / TIMES) * height * this._pixel]
      for (const part of this._around.cells?.[at] ?? [null]) {
        const shown = part ?? this._picture
        if (shown) drawPart(snapshot, shown, x, y, (width * this._pixel) / shown.area.width)
      }
    }
  }
}

GObject.type_ensure(InGameView.$gtype)
