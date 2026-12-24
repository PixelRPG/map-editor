import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

/** One look to choose, `label` as a msgid. */
export interface FigureCard {
  readonly id: string
  readonly label: string
  readonly picture: Gdk.Paintable
}

/** Three times the pixels of a figure, so none is blurred. */
const PICTURE_PX = 48

/**
 * "What it looks like": the figures side by side, one of them picked. It
 * follows {@link suggest} until the person picks one; from then on it stays.
 */
export class FigureChoiceGroup extends Adw.PreferencesGroup {
  private readonly _buttons = new Map<string, Gtk.ToggleButton>()
  private _chosen = false

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgFigureChoiceGroup' }, FigureChoiceGroup)
  }

  constructor(params: Partial<Adw.PreferencesGroup.ConstructorProps>, figures: readonly FigureCard[]) {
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
    this.add(row)
  }

  /** Pick the figure `id`, unless the person already chose one. */
  suggest(id: string | undefined): void {
    if (!this._chosen && id) this._buttons.get(id)?.set_active(true)
  }

  /** The pick on screen. */
  getFigure(): string | undefined {
    for (const [id, button] of this._buttons) if (button.get_active()) return id
    return undefined
  }
}

GObject.type_ensure(FigureChoiceGroup.$gtype)
