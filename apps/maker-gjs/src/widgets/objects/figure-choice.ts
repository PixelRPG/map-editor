import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { GdkSprite, signalsOf, type SpriteSetImportResult } from '@pixelrpg/gjs'
import { pixelsOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { gettext as _ } from 'gettext'

import { standingCell } from '../../services/clothes-drawing.ts'
import { choiceButton, ChoiceRows } from '../choice-rows.ts'

/** One look to choose, `label` as it is read on screen. */
export interface FigureCard {
  readonly id: string
  readonly label: string
  /** A picture that is still being read shows as soon as it is there. */
  readonly picture: Gdk.Paintable | Promise<Gdk.Paintable | null>
}

/** Lets the person choose a picture file; answers when there is one. */
export type AskOwnPicture = (parent: Gtk.Widget, onChosen: (picture: SpriteSetImportResult) => void) => void

/** Lets the person draw a figure with `look` faintly below; answers when they are done, `null` when nothing is drawn. */
export type DrawOwnLook = (
  parent: Gtk.Widget,
  look: string | undefined,
  onDrawn: (picture: SpriteSetImportResult | null) => void,
) => void

/** The ways to a look that is not among the figures. */
export interface OwnLooks {
  readonly askOwn: AskOwnPicture
  readonly drawOwn?: DrawOwnLook
}

/** Three times the pixels of a figure, so none is blurred. */
const PICTURE_PX = 48

/**
 * "What it looks like": the first figures three in a row, one of them picked,
 * below them the way to the others and to a picture of one's own.
 */
export class FigureChoiceGroup extends Adw.PreferencesGroup {
  private readonly _rows: ChoiceRows
  private readonly _buttons = new Map<string, Gtk.ToggleButton>()
  private _own: {
    readonly button: Gtk.ToggleButton
    readonly picture: SpriteSetImportResult
    readonly isDrawn: boolean
  } | null = null
  /** The figure that was picked when somebody went to draw. */
  private _lookBefore: string | undefined

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgFigureChoiceGroup' }, FigureChoiceGroup)
  }

  constructor(params: Partial<Adw.PreferencesGroup.ConstructorProps>, figures: readonly FigureCard[], own?: OwnLooks) {
    super({ title: _('What it looks like'), ...params })
    let first: Gtk.ToggleButton | null = null
    for (const { id, label, picture } of figures) {
      const image = new Gtk.Image({ pixelSize: PICTURE_PX, marginTop: 6 })
      if (picture instanceof Promise) void picture.then((found) => image.set_from_paintable(found))
      else image.set_from_paintable(picture)
      const button = choiceButton(image, label, first)
      first ??= button
      this._buttons.set(id, button)
    }
    this._rows = new ChoiceRows([...this._buttons.values()], _('More figures…'))
    if (first) this.add(this._rows)
    if (own) this._offerOwn(own, first)
  }

  /** One card for a picture of their own, wherever it is from: the last one counts. */
  private _offerOwn({ askOwn, drawOwn }: OwnLooks, group: Gtk.ToggleButton | null): void {
    const marginTop = group ? 12 : 0
    const image = new Gtk.Image({ pixelSize: PICTURE_PX })
    const content = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER })
    content.append(image)
    const label = new Gtk.Label()
    content.append(label)
    const button = new Gtk.ToggleButton({ child: content, group, visible: false, marginTop })
    const ask = new Gtk.Button({ label: _('Own picture…'), hexpand: true })
    const take = (picture: SpriteSetImportResult, isDrawn: boolean) => {
      this._own = { button, picture, isDrawn }
      image.set_from_paintable(pictureOfImport(picture))
      // Translators: on the button of a picture somebody drew in the app just now.
      label.set_label(isDrawn ? _('Own drawing') : _('Own picture'))
      button.set_visible(true)
      button.set_active(true)
      ask.set_label(isDrawn ? _('Own picture…') : _('Another picture…'))
    }
    signalsOf(ask).connect(ask, 'clicked', () => askOwn(this, (picture) => take(picture, false)))
    const ways = new Adw.WrapBox({ childSpacing: 12, lineSpacing: 12, marginTop, justify: Adw.JustifyMode.FILL })
    if (drawOwn)
      ways.append(this._drawButton(drawOwn, (picture) => (picture ? take(picture, true) : this._dropDrawn())))
    ways.append(ask)
    this.add(button)
    this.add(ways)
  }

  private _drawButton(drawOwn: DrawOwnLook, onDrawn: Parameters<DrawOwnLook>[2]): Gtk.Button {
    const button = new Gtk.Button({ label: _('Draw it yourself'), hexpand: true })
    signalsOf(button).connect(button, 'clicked', () => {
      this._lookBefore = this.getFigure() ?? this._lookBefore
      drawOwn(this, this._lookBefore, onDrawn)
    })
    return button
  }

  /** They wiped all of it again. */
  private _dropDrawn(): void {
    if (!this._own?.isDrawn) return
    const { button } = this._own
    const wasPicked = button.get_active()
    this._own = null
    button.set_visible(false)
    if (wasPicked) this.suggest(this._lookBefore)
  }

  /** The figure that is picked before the person picks one. */
  suggest(id: string | undefined): void {
    const button = id ? this._buttons.get(id) : undefined
    if (!button) return
    button.set_active(true)
    this._rows.bringIntoSight(button)
  }

  /** The picture of their own the person brought, while it is the pick on screen. */
  getOwnPicture(): SpriteSetImportResult | undefined {
    return this._own?.button.get_active() ? this._own.picture : undefined
  }

  /** Whether {@link getOwnPicture} is one they drew here. */
  get isOwnDrawn(): boolean {
    return this._own?.isDrawn ?? false
  }

  /** Another picture was picked elsewhere; the one of their own stays there to be taken again. */
  dropOwnPicture(): void {
    this._own?.button.set_active(false)
  }

  /** The pick on screen. */
  getFigure(): string | undefined {
    for (const [id, button] of this._buttons) if (button.get_active()) return id
    return undefined
  }
}

/** What the project will hold: the changed picture, else the file. Of a figure only how it looks at you. */
function pictureOfImport({ data, image, sourcePath }: SpriteSetImportResult): Gdk.Paintable | null {
  try {
    const sheet = image ? Gdk.Texture.new_from_bytes(new GLib.Bytes(image)) : Gdk.Texture.new_from_filename(sourcePath)
    const standing = data.characterAnimations?.length ? standingCell(data, pixelsOf(sheet), 'down') : undefined
    if (!standing) return sheet
    const { width, height } = standing
    return GdkSprite.fromSubTexture(textureOf(standing), 0, 0, width, height).createPaintable({ keepAspectRatio: true })
  } catch {
    return null
  }
}

GObject.type_ensure(FigureChoiceGroup.$gtype)
