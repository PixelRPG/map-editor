import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import type { StandingFigure } from '../cast/drawing-picture.ts'
import { drawGround, drawPart, type PicturePart, partOf } from './picture-part.ts'

/** The place of a map a picture is for: its cells with one more on each side. */
export interface CellsAround {
  readonly columns: number
  /** Row by row, what lies on each from below; `null` is the tile of the picture somebody draws that belongs there. */
  readonly cells: readonly (readonly (PicturePart | null)[])[]
}

/** What of the game stands around a picture somebody draws. */
export interface GameAround {
  /** How large a tile is, in pixels. */
  readonly tile: { readonly width: number; readonly height: number }
  /** What one walks on; `null` for a game without: then there is a meadow. */
  readonly ground: PicturePart | null
  readonly hero: StandingFigure | null
  /** The place the picture is for, when it is for one alone; it is shown there then. */
  readonly cells?: CellsAround
  /** Whether the picture is one of several tiles: a wall or a roof, and no ground that goes on beside itself. */
  readonly isPiece?: boolean
  /** Whether it is to be ground: it lies side by side with itself from the first stroke on. */
  readonly isGround?: boolean
}

/** What a tap would do, as a small sign beside the figures. */
export enum InGameSign {
  Play = 'media-playback-start-symbolic',
  Pause = 'media-playback-pause-symbolic',
}

const COLUMNS = 4
const ROWS = 2
/** What is seen of the ground below the feet, in tiles. */
const BELOW_FEET = 0.4
/** A tile of ground lies this often beside and below itself, so that one sees whether its edges fit. */
const TIMES = 3
/** How large the sign is, and the icon in it. */
const SIGN = 24
const SIGN_ICON = 16
/** How far it is from the edge where no place is free. */
const SIGN_RIM = 4

/**
 * The picture as it stands in the game, on its ground beside its hero, all of them as large as they are to each other;
 * a tile of ground as it lies there, side by side with itself; and one for a single place of a map in that place.
 */
export class InGameView extends Gtk.Widget {
  private _around: GameAround = { tile: { width: 16, height: 16 }, ground: null, hero: null }
  private _picture: PicturePart | null = null
  private _below: PicturePart | null = null
  private _moment: { readonly part: PicturePart; readonly isMirrored: boolean } | null = null
  private _sign: InGameSign | null = null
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
    const before = this._picture?.area
    this._picture = partOf(picture)
    if (before?.width !== picture.width || before.height !== picture.height) this.queue_resize()
    this.queue_draw()
  }

  /** Another picture in place of the one somebody draws, as large, while a figure walks or the picture moves by itself. */
  setMoment(picture: Picture | null, isMirrored = false): void {
    this._moment = picture && { part: partOf(picture), isMirrored }
    this.queue_draw()
  }

  setSign(sign: InGameSign | null): void {
    if (this._sign === sign) return
    this._sign = sign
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
    return (this._isGround && !this._around.isPiece) || this._around.cells !== undefined
  }

  /** How many cells are seen, across and down. */
  private get _span(): readonly [number, number] {
    const { cells, tile, hero } = this._around
    if (cells) return [cells.columns, cells.cells.length / cells.columns]
    if (this._isTiled) return [TIMES, TIMES]
    const { width = 0, height = 0 } = this._picture?.area ?? {}
    // Half a tile at each edge, and one between the two.
    const beside = hero ? widthOf(hero) / tile.width : 0
    return [Math.max(COLUMNS, width / tile.width + beside + 2), Math.max(ROWS, height / tile.height + BELOW_FEET)]
  }

  /** A larger picture gets no more room than a tile has, so its pixels are smaller. */
  private get _pixel(): number {
    const pixel = Math.max(1, Math.round((this.scale * 16) / this._around.tile.width))
    const [columns, rows] = this._span
    const usual = this._isTiled ? [TIMES, TIMES] : [COLUMNS, ROWS]
    const share = Math.min(1, usual[0] / columns, usual[1] / rows)
    return share === 1 ? pixel : Math.max(0.5, Math.floor(pixel * share * 2) / 2)
  }

  /** A tile of ground may be larger than those of the start map. */
  private get _cell(): { readonly width: number; readonly height: number } {
    const { cells, tile } = this._around
    const area = this._isTiled ? this._picture?.area : undefined
    if (!area) return tile
    if (!cells) return area
    const [columns, rows] = this._span
    return { width: area.width / (columns - 2), height: area.height / (rows - 2) }
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const isAcross = orientation === Gtk.Orientation.HORIZONTAL
    const { width, height } = this._cell
    const [columns, rows] = this._span
    const size = Math.ceil((isAcross ? columns * width : rows * height) * this._pixel)
    return [size, size, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const { tile, ground, hero } = this._around
    const [pixel, width, height] = [this._pixel, this.get_width(), this.get_height()]
    if (this._around.isGround && ground) drawGround(snapshot, ground, { tile: tile.width * pixel, width, height })
    if (this._isTiled) {
      this._drawCells(snapshot)
      if (this._sign) this._drawSign(snapshot, this._sign, width - SIGN / 2 - SIGN_RIM)
      return
    }
    if (ground) drawGround(snapshot, ground, { tile: tile.width * pixel, width, height })
    // Both stand on one line, a little above the lower edge.
    const floor = height - Math.round(tile.height * BELOW_FEET) * pixel
    const edge = tile.width * 0.5 * pixel
    const wide = (this._picture?.area.width ?? 0) * pixel
    // Whoever is alone has the middle.
    const left = hero ? edge : Math.round((width - wide) / 2)
    if (this._moment) this._drawMoment(snapshot, left, floor, pixel)
    else {
      for (const part of [this._below, this._picture]) {
        if (part) drawPart(snapshot, part, left, floor - part.area.height * pixel, pixel)
      }
    }
    const heroLeft = width - edge - (hero ? widthOf(hero) * pixel : 0)
    if (hero) drawPart(snapshot, hero, heroLeft, floor - hero.height * pixel, (hero.height * pixel) / hero.area.height)
    const right = left + wide
    if (this._sign) this._drawSign(snapshot, this._sign, hero ? (right + heroLeft) / 2 : (right + width) / 2)
  }

  private _drawMoment(snapshot: Gtk.Snapshot, left: number, floor: number, pixel: number): void {
    if (!this._moment) return
    const { part, isMirrored } = this._moment
    const top = floor - part.area.height * pixel
    snapshot.save()
    if (isMirrored) {
      snapshot.translate(new Graphene.Point().init(2 * left + part.area.width * pixel, 0))
      snapshot.scale(-1, 1)
    }
    drawPart(snapshot, part, left, top, pixel)
    snapshot.restore()
  }

  /** Beside the figures, never on one. */
  private _drawSign(snapshot: Gtk.Snapshot, sign: InGameSign, middle: number): void {
    const [x, y] = [Math.round(middle - SIGN / 2), Math.round((this.get_height() - SIGN) / 2)]
    const circle = new Gsk.RoundedRect().init_from_rect(new Graphene.Rect().init(x, y, SIGN, SIGN), SIGN / 2)
    snapshot.push_rounded_clip(circle)
    snapshot.append_color(colourOf('rgba(0, 0, 0, 0.65)'), circle.bounds)
    snapshot.pop()
    const direction = this.get_direction()
    const icon = Gtk.IconTheme.get_for_display(this.get_display()).lookup_icon(
      sign,
      null,
      SIGN_ICON,
      this.get_scale_factor(),
      direction,
      Gtk.IconLookupFlags.FORCE_SYMBOLIC,
    )
    snapshot.save()
    snapshot.translate(new Graphene.Point().init(x + (SIGN - SIGN_ICON) / 2, y + (SIGN - SIGN_ICON) / 2))
    icon.snapshot_symbolic(snapshot, SIGN_ICON, SIGN_ICON, [colourOf('white')])
    snapshot.restore()
  }

  private _drawCells(snapshot: Gtk.Snapshot): void {
    const { width, height } = this._cell
    const [columns, rows] = this._span
    for (let at = 0; at < columns * rows; at++) {
      const [column, row] = [at % columns, Math.floor(at / columns)]
      const picture = this._moment?.part ?? this._picture
      const own = picture && {
        ...picture,
        area: this._around.cells ? { x: (column - 1) * width, y: (row - 1) * height, width, height } : picture.area,
      }
      for (const part of this._around.cells?.cells[at] ?? [null]) {
        const shown = part ?? own
        const [x, y] = [column * width * this._pixel, row * height * this._pixel]
        if (shown) drawPart(snapshot, shown, x, y, (width * this._pixel) / shown.area.width)
      }
    }
  }
}

/** In map pixels. */
const widthOf = ({ area, height }: StandingFigure): number => (area.width * height) / area.height

function colourOf(words: string): Gdk.RGBA {
  const colour = new Gdk.RGBA()
  colour.parse(words)
  return colour
}

GObject.type_ensure(InGameView.$gtype)
