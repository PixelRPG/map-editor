import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import { rect } from './canvas-paint.ts'
import type { GameAround } from './in-game-view.ts'
import { drawPart, type PicturePart, partOf } from './picture-part.ts'

const HEIGHT = 84
const LEAST_WIDTH = 60
/** Free around the picture, in its pixels. */
const AIR = 4
const MOST_ZOOM = 4

/** A picture on the ground of its game, as large as it fits. Ground itself lies there side by side. */
export class MovingCard extends Gtk.Widget {
  private _part: PicturePart | null = null
  private _picture: Picture | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgMovingCard' }, MovingCard)
  }

  constructor(
    private readonly _around: GameAround,
    private _isGround: boolean,
  ) {
    super({ hexpand: true, overflow: Gtk.Overflow.HIDDEN, cssClasses: ['in-game-view'] })
  }

  get picture(): Picture | null {
    return this._picture
  }

  setPicture(picture: Picture): void {
    if (this._picture === picture) return
    this._picture = picture
    this._part = partOf(picture)
    this.queue_draw()
  }

  /** Whether the picture lies side by side with itself. */
  setGround(isGround: boolean): void {
    if (this._isGround === isGround) return
    this._isGround = isGround
    this.queue_draw()
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const size = orientation === Gtk.Orientation.VERTICAL ? HEIGHT : LEAST_WIDTH
    return [size, size, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    if (!this._part) return
    const [width, height] = [this.get_width(), this.get_height()]
    const { width: across, height: down } = this._part.area
    const fits = Math.min(width / (across + AIR), height / (down + AIR), MOST_ZOOM)
    const zoom = Math.max(0.5, Math.floor(fits * 2) / 2)
    const [x, y] = [Math.round((width - across * zoom) / 2), Math.round((height - down * zoom) / 2)]
    const { ground, tile } = this._around
    if (this._isGround) this._cover(snapshot, this._part, x, y, zoom)
    else if (ground) this._cover(snapshot, ground, x, y, (tile.width * zoom) / ground.area.width)
    if (!this._isGround) drawPart(snapshot, this._part, x, y, zoom)
  }

  private _cover(snapshot: Gtk.Snapshot, part: PicturePart, x: number, y: number, zoom: number): void {
    const cell = rect(x, y, part.area.width * zoom, part.area.height * zoom)
    snapshot.push_repeat(rect(0, 0, this.get_width(), this.get_height()), cell)
    drawPart(snapshot, part, x, y, zoom)
    snapshot.pop()
  }
}
