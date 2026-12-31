import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import { type StandingFigure, textureOf } from '../cast/drawing-picture.ts'
import type { Area } from '../cast/sheet-view.ts'

/** A piece of a picture. */
export interface PicturePart {
  readonly texture: Gdk.Texture
  readonly area: Area
}

/** What of the game stands around a picture somebody draws. */
export interface GameAround {
  /** How large a tile is, in pixels. */
  readonly tile: { readonly width: number; readonly height: number }
  /** What one walks on; `null` for a game without: then there is a meadow. */
  readonly ground: PicturePart | null
  readonly hero: StandingFigure | null
}

const COLUMNS = 4
const ROWS = 2

/** The picture as it stands in the game, on its ground beside its hero, all of them as large as they are to each other. */
export class InGameView extends Gtk.Widget {
  private _around: GameAround = { tile: { width: 16, height: 16 }, ground: null, hero: null }
  private _picture: PicturePart | null = null
  private _below: PicturePart | null = null
  private _scale = 2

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

  /** What the picture is worn on. */
  setBelow(picture: Picture | null): void {
    this._below = picture && partOf(picture)
    this.queue_draw()
  }

  private get _pixel(): number {
    return Math.max(1, Math.round((this.scale * 16) / this._around.tile.width))
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const { width, height } = this._around.tile
    const size = orientation === Gtk.Orientation.HORIZONTAL ? COLUMNS * width : ROWS * height
    return [size * this._pixel, size * this._pixel, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const { tile, ground, hero } = this._around
    const [pixel, width, height] = [this._pixel, this.get_width(), this.get_height()]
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
}

GObject.type_ensure(InGameView.$gtype)

function partOf(picture: Picture): PicturePart {
  return { texture: textureOf(picture), area: { x: 0, y: 0, width: picture.width, height: picture.height } }
}

function drawPart(snapshot: Gtk.Snapshot, { texture, area }: PicturePart, x: number, y: number, zoom: number): void {
  snapshot.push_clip(new Graphene.Rect().init(x, y, area.width * zoom, area.height * zoom))
  snapshot.append_scaled_texture(
    texture,
    zoom < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST,
    new Graphene.Rect().init(
      x - area.x * zoom,
      y - area.y * zoom,
      texture.get_width() * zoom,
      texture.get_height() * zoom,
    ),
  )
  snapshot.pop()
}
