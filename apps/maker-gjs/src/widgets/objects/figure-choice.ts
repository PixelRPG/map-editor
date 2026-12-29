import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { signalsOf, type SpriteSetImportResult } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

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

/** Three times the pixels of a figure, so none is blurred. */
const PICTURE_PX = 48

/**
 * "What it looks like": the first figures three in a row, one of them picked,
 * below them the way to the others and to a picture of one's own.
 */
export class FigureChoiceGroup extends Adw.PreferencesGroup {
  private readonly _rows: ChoiceRows
  private readonly _buttons = new Map<string, Gtk.ToggleButton>()
  private _own: { readonly button: Gtk.ToggleButton; readonly picture: SpriteSetImportResult } | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgFigureChoiceGroup' }, FigureChoiceGroup)
  }

  constructor(
    params: Partial<Adw.PreferencesGroup.ConstructorProps>,
    figures: readonly FigureCard[],
    askOwn?: AskOwnPicture,
  ) {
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
    if (askOwn) this._offerOwn(askOwn, first)
  }

  private _offerOwn(askOwn: AskOwnPicture, group: Gtk.ToggleButton | null): void {
    const ask = new Gtk.Button({ label: _('Own picture…'), marginTop: group ? 12 : 0 })
    const image = new Gtk.Image({ pixelSize: PICTURE_PX })
    const content = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER })
    content.append(image)
    content.append(new Gtk.Label({ label: _('Own picture') }))
    const button = new Gtk.ToggleButton({ child: content, group, visible: false, marginTop: ask.marginTop })
    signalsOf(ask).connect(ask, 'clicked', () =>
      askOwn(this, (picture) => {
        this._own = { button, picture }
        image.set_from_paintable(textureOfImport(picture))
        button.set_visible(true)
        button.set_active(true)
        ask.set_label(_('Another picture…'))
      }),
    )
    this.add(button)
    this.add(ask)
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

/** What the project will hold: the changed picture, else the file. */
function textureOfImport({ image, sourcePath }: SpriteSetImportResult): Gdk.Texture | null {
  try {
    return image ? Gdk.Texture.new_from_bytes(new GLib.Bytes(image)) : Gdk.Texture.new_from_filename(sourcePath)
  } catch {
    return null
  }
}

GObject.type_ensure(FigureChoiceGroup.$gtype)
