import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import type { StandingFigure } from './drawing-picture.ts'
import { type SizeChoice, sizeChoices, USUAL_HERO_HEIGHT } from './drawing.model.ts'
import type { Area } from './sheet-view.ts'

const PREVIEW_WIDTH = 104
const PREVIEW_HEIGHT = 72
const GAP = 6

/** What {@link DrawingSizeRow} asks about. */
export interface SizedPicture {
  readonly texture: Gdk.Texture
  readonly area: Area
  /** How tall it stands now, in map pixels; absent = nobody chose yet. */
  readonly worldHeight?: number
  /** How tall it stands with every pixel as it was drawn; absent = far too large for that. */
  readonly drawnHeight?: number
  /** Who stands beside it; `null` when the hero itself wears it, or there is no hero. */
  readonly hero: StandingFigure | null
}

/** How the host reads and keeps the size of the project's pictures. */
export interface PictureSizes {
  /** `null` for a sheet whose size is not a question. */
  read(spriteSetId: string): Promise<SizedPicture | null>
  choose(spriteSetId: string, worldHeight: number): void
  /** Who a new picture is compared with; `null` without a hero to look at. */
  hero(): Promise<StandingFigure | null>
}

/** The hero and the picture side by side on one ground, as large as they are to each other in the game. */
class SizePreview extends Gtk.Widget {
  private _figures: readonly StandingFigure[] = []

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgSizePreview' }, SizePreview)
  }

  setFigures(figures: readonly StandingFigure[]): void {
    this._figures = figures
    this.queue_draw()
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const size = orientation === Gtk.Orientation.HORIZONTAL ? PREVIEW_WIDTH : PREVIEW_HEIGHT
    return [size, size, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    const widthOf = ({ area, height }: StandingFigure) => (area.width * height) / area.height
    const wide = this._figures.reduce((sum, figure) => sum + widthOf(figure), 0)
    const tall = Math.max(...this._figures.map(({ height }) => height))
    if (!(wide > 0)) return
    const room = this.get_width() - GAP * (this._figures.length - 1)
    // Two small ones would be blown up to fill the row; this much is enough.
    const scale = Math.min(room / wide, this.get_height() / tall, 3)
    let left = (room - wide * scale) / 2
    for (const figure of this._figures) {
      const { texture, area, height } = figure
      const zoom = (height * scale) / area.height
      const top = this.get_height() - height * scale
      snapshot.push_clip(rect(left, top, widthOf(figure) * scale, height * scale))
      snapshot.append_scaled_texture(
        texture,
        zoom < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST,
        rect(left - area.x * zoom, top - area.y * zoom, texture.get_width() * zoom, texture.get_height() * zoom),
      )
      snapshot.pop()
      left += widthOf(figure) * scale + GAP
    }
  }
}

function rect(x: number, y: number, width: number, height: number): Graphene.Rect {
  return new Graphene.Rect().init(x, y, width, height)
}

export interface DrawingSizeRowSignals extends Adw.ComboRow.SignalSignatures {
  'size-chosen': (worldHeight: number) => void
}

/**
 * "How large in the game", counted in heroes, with the two of them to look
 * at. The project keeps the height only, so a hero who gets another look
 * later changes nobody else's size. A picture that stands at none of these
 * heights says so in an entry of its own: what is shown is what one gets.
 */
export class DrawingSizeRow extends Adw.ComboRow {
  private readonly _preview = new SizePreview({ valign: Gtk.Align.CENTER, margin_top: 6, margin_bottom: 6 })
  private _picture: SizedPicture | null = null
  private _choices: readonly SizeChoice[] = []
  private _syncing = false
  private _sheet: { readonly sizes: PictureSizes; readonly id: string } | null = null

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgDrawingSizeRow',
        Signals: { 'size-chosen': { param_types: [GObject.TYPE_INT] } },
      },
      DrawingSizeRow,
    )
  }

  declare connect: GObject.SignalMethods<this, DrawingSizeRowSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, DrawingSizeRowSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, DrawingSizeRowSignals>['emit']

  constructor(params: Partial<Adw.ComboRow.ConstructorProps> = {}) {
    super({ title: _('How large in the game'), use_subtitle: true, ...params })
    this.add_prefix(this._preview)
    this.connect('notify::selected', () => {
      if (this._syncing) return
      this._draw()
      this.emit('size-chosen', this.worldHeight)
      this._sheet?.sizes.choose(this._sheet.id, this.worldHeight)
    })
  }

  /** Ask about a sheet of the project and keep the answer there; hidden for a sheet that has no such question. */
  async showSheet(sizes: PictureSizes | undefined, id: string): Promise<void> {
    const sheet = sizes && id ? { sizes, id } : null
    if (id !== this._sheet?.id) this.set_visible(false)
    this._sheet = sheet
    const picture = (await sheet?.sizes.read(id)) ?? null
    if (sheet !== this._sheet) return
    this.set_visible(picture !== null)
    this.setPicture(picture)
  }

  /**
   * Show how large `picture` stands; does not count as choosing. With
   * `keepsChoice` it is the same picture cut anew, and the choice made for it stays.
   */
  setPicture(picture: SizedPicture | null, keepsChoice = false): void {
    const chosen = keepsChoice ? this._choices[this.get_selected()]?.size : undefined
    this._picture = picture
    if (!picture) return
    const { area, worldHeight: now, drawnHeight: drawn } = picture
    this._choices = sizeChoices({ heroHeight: picture.hero?.height ?? USUAL_HERO_HEIGHT, area, now, drawn })
    const words: Record<SizeChoice['size'], string> = {
      drawn: _('As it was drawn'),
      now: _('As it is now'),
      0.5: _('Small'),
      1: picture.hero ? _('As large as the hero') : _('Normal'),
      2: _('Twice as large'),
      3: _('Huge'),
    }
    const isShown = ({ size, height }: SizeChoice) =>
      chosen !== undefined ? size === chosen : now === undefined ? size === 1 : height === now
    this._syncing = true
    this.set_model(Gtk.StringList.new(this._choices.map(({ size }) => words[size])))
    this.set_selected(Math.max(0, this._choices.findIndex(isShown)))
    this._syncing = false
    this._draw()
  }

  /** How tall the picture stands at the choice on screen, in map pixels. */
  get worldHeight(): number {
    return this._choices[this.get_selected()]?.height ?? USUAL_HERO_HEIGHT
  }

  private _draw(): void {
    const picture = this._picture
    if (!picture) return
    const own = { texture: picture.texture, area: picture.area, height: this.worldHeight }
    this._preview.setFigures(picture.hero ? [picture.hero, own] : [own])
  }
}

GObject.type_ensure(DrawingSizeRow.$gtype)
