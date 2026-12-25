import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { SpriteSetImportResult } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

/** One look to choose, `label` as a msgid. */
export interface FigureCard {
  readonly id: string
  readonly label: string
  readonly picture: Gdk.Paintable
}

/** Lets the person choose a picture file; answers when there is one. */
export type AskOwnPicture = (parent: Gtk.Widget, onChosen: (picture: SpriteSetImportResult) => void) => void

/** Three times the pixels of a figure, so none is blurred. */
const PICTURE_PX = 48

/**
 * "What it looks like": the figures side by side, one of them picked, and
 * below them the way to a picture of one's own. It follows {@link suggest}
 * until the person picks one; from then on it stays.
 */
export class FigureChoiceGroup extends Adw.PreferencesGroup {
  private readonly _buttons = new Map<string, Gtk.ToggleButton>()
  private _chosen = false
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
    const row = new Gtk.Box({ spacing: 12, homogeneous: true })
    let first: Gtk.ToggleButton | null = null
    for (const { id, label, picture } of figures) {
      const image = new Gtk.Image({ pixelSize: PICTURE_PX, marginTop: 6 })
      image.set_from_paintable(picture)
      const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
      content.append(image)
      content.append(new Gtk.Label({ label: _(label) }))
      const button = new Gtk.ToggleButton({ child: content, group: first })
      first ??= button
      // Only a person clicks; `set_active` does not.
      button.connect('clicked', () => {
        this._chosen = true
      })
      row.append(button)
      this._buttons.set(id, button)
    }
    if (first) this.add(row)
    if (askOwn) this._offerOwn(askOwn, first)
  }

  private _offerOwn(askOwn: AskOwnPicture, group: Gtk.ToggleButton | null): void {
    const ask = new Gtk.Button({ label: _('Own picture…'), marginTop: group ? 12 : 0 })
    const image = new Gtk.Image({ pixelSize: PICTURE_PX })
    const content = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER })
    content.append(image)
    content.append(new Gtk.Label({ label: _('Own picture') }))
    const button = new Gtk.ToggleButton({ child: content, group, visible: false, marginTop: ask.marginTop })
    button.connect('clicked', () => {
      this._chosen = true
    })
    ask.connect('clicked', () =>
      askOwn(this, (picture) => {
        this._own = { button, picture }
        this._chosen = true
        image.set_from_paintable(textureOfImport(picture))
        button.set_visible(true)
        button.set_active(true)
        ask.set_label(_('Another picture…'))
      }),
    )
    this.add(button)
    this.add(ask)
  }

  /** Pick the figure `id`, unless the person already chose one. */
  suggest(id: string | undefined): void {
    if (!this._chosen && id) this._buttons.get(id)?.set_active(true)
  }

  /** The picture of their own the person brought, while it is the pick on screen. */
  getOwnPicture(): SpriteSetImportResult | undefined {
    return this._own?.button.get_active() ? this._own.picture : undefined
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
