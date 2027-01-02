import Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'

import { signalsOf } from '../../utils/discard.ts'
import { SmallPicture } from '../picture/small-picture.ts'

const SIDE = 60

/** A button with a picture of the house on it. */
export class HouseCard {
  private readonly _picture = new SmallPicture()
  private readonly _tick = new Gtk.Image({
    iconName: 'object-select-symbolic',
    halign: Gtk.Align.END,
    valign: Gtk.Align.END,
    cssClasses: ['look-tick'],
  })

  constructor(
    readonly name: string,
    readonly button: Gtk.Button,
    tapped: () => void,
    { side = SIDE, hasWords = false }: { readonly side?: number; readonly hasWords?: boolean } = {},
  ) {
    this._picture.setSide(side)
    const over = new Gtk.Overlay({ child: this._picture })
    over.add_overlay(this._tick)
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4, valign: Gtk.Align.CENTER })
    box.append(over)
    if (hasWords) box.append(new Gtk.Label({ label: name, wrap: true }))
    else button.set_tooltip_text(name)
    button.set_child(box)
    button.add_css_class('look-card')
    button.update_property([Gtk.AccessibleProperty.LABEL], [name])
    signalsOf(button).connect(button, 'clicked', tapped)
  }

  /** `isShown`: of all that are chosen, the one the large picture has. */
  show(picture: Picture, isChosen: boolean, isShown = false): void {
    this._picture.setLayers(picture, null, null)
    this._tick.set_visible(isChosen)
    if (isShown) this.button.add_css_class('shown')
    else this.button.remove_css_class('shown')
    if (this.button instanceof Gtk.ToggleButton) this.button.set_active(isChosen)
  }
}

export const headingOf = (label: string, style: string) =>
  new Gtk.Label({ label, wrap: true, xalign: 0, accessibleRole: Gtk.AccessibleRole.HEADING, cssClasses: [style] })
