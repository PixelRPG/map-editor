import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'
import type { Colour, ColourRamp, RampName } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { sayChosen } from '../../utils/say-chosen.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'

const NAMES: Readonly<Record<RampName, () => string>> = {
  red: () => _('Red'),
  orange: () => _('Orange'),
  yellow: () => _('Yellow'),
  green: () => _('Green'),
  turquoise: () => _('Turquoise'),
  blue: () => _('Blue'),
  violet: () => _('Violet'),
  pink: () => _('Pink'),
  brown: () => _('Brown'),
  grey: () => _('Grey'),
}

/** By place in the ramp, from its first. */
const SHADES: ReadonlyArray<() => string> = [
  () => _('very dark'),
  () => _('dark'),
  () => _('medium'),
  () => _('light'),
  () => _('very light'),
]

/** What a colour is called: "Blue, dark". */
export function colourWords({ name, colours }: ColourRamp, colour: Colour): string {
  const shade = SHADES[colours.indexOf(colour)]
  if (!shade) return NAMES[name]()
  // Translators: a colour to draw with: %1$s is its name such as "Blue", %2$s how dark it is.
  return fillPlaceholders(_('%1$s, %2$s'), NAMES[name](), shade())
}

class ColourFace extends Gtk.Widget {
  private _colour = new Gdk.RGBA()

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgColourFace' }, ColourFace)
  }

  constructor(colour: Colour) {
    super({ hexpand: true, vexpand: true, canTarget: false, cssClasses: ['colour-face'] })
    this._colour.parse(colour)
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    snapshot.append_color(this._colour, new Graphene.Rect().init(0, 0, this.get_width(), this.get_height()))
  }
}

export interface ColourRowsSignals extends Gtk.Box.SignalSignatures {
  'colour-chosen': (colour: Colour) => void
}

/** Ramps below each other, each from dark to light. One of the colours is in hand. */
export class ColourRows extends Gtk.Box {
  private _ramps: readonly ColourRamp[] = []
  private _buttons: Array<{ readonly button: Gtk.Button; readonly colour: Colour }> = []

  static {
    GObject.registerClass(
      { GTypeName: 'PixelRpgColourRows', Signals: { 'colour-chosen': { param_types: [GObject.TYPE_STRING] } } },
      ColourRows,
    )
  }

  declare connect: GObject.SignalMethods<this, ColourRowsSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ColourRowsSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ColourRowsSignals>['emit']

  constructor(params: Partial<Gtk.Box.ConstructorProps> = {}) {
    super({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 2,
      // The colours fill their buttons; that is no wish for all the room of the page.
      vexpand: false,
      vexpandSet: true,
      accessibleRole: Gtk.AccessibleRole.LIST_BOX,
      ...params,
    })
  }

  setRamps(ramps: readonly ColourRamp[], chosen: Colour): void {
    if (ramps !== this._ramps) this._build(ramps)
    this.setChosen(chosen)
  }

  setChosen(chosen: Colour): void {
    for (const { button, colour } of this._buttons) {
      const isChosen = colour === chosen
      if (isChosen) button.add_css_class('chosen')
      else button.remove_css_class('chosen')
      sayChosen(button, isChosen)
    }
  }

  private _build(ramps: readonly ColourRamp[]): void {
    discardChildren(this)
    this._ramps = ramps
    this._buttons = []
    for (const ramp of ramps) {
      const row = new Gtk.Box({ homogeneous: true, spacing: 2 })
      for (const colour of ramp.colours) row.append(this._button(ramp, colour))
      this.append(row)
    }
  }

  private _button(ramp: ColourRamp, colour: Colour): Gtk.Button {
    const words = colourWords(ramp, colour)
    const button = new Gtk.Button({
      child: new ColourFace(colour),
      cssClasses: ['flat', 'colour-swatch'],
      tooltipText: words,
      accessibleRole: Gtk.AccessibleRole.OPTION,
    })
    button.update_property([Gtk.AccessibleProperty.LABEL], [words])
    signalsOf(button).connect(button, 'clicked', () => this.emit('colour-chosen', colour))
    this._buttons.push({ button, colour })
    return button
  }
}

GObject.type_ensure(ColourRows.$gtype)
