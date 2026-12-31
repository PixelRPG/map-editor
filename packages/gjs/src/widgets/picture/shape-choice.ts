import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { Shape } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'

/** What a popover has around its content, and a little air. */
const RIM = 12

export interface ShapeChoiceSignals extends Gtk.Popover.SignalSignatures {
  chosen: (shape: Shape) => void
}

/** The shapes one can draw, side by side over the button they belong to. One tap takes one. */
export class ShapeChoice extends Gtk.Popover {
  private readonly _buttons = new Map<Shape, Gtk.ToggleButton>()

  static {
    GObject.registerClass(
      { GTypeName: 'PixelRpgShapeChoice', Signals: { chosen: { param_types: [GObject.TYPE_STRING] } } },
      ShapeChoice,
    )
  }

  declare connect: GObject.SignalMethods<this, ShapeChoiceSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ShapeChoiceSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ShapeChoiceSignals>['emit']

  constructor() {
    super()
    this.update_property([Gtk.AccessibleProperty.LABEL], [_('Shapes')])
    const row = new Gtk.Box({ spacing: 2 })
    for (const shape of Object.values(Shape)) {
      const button = this._buttonFor(shape)
      button.set_group(this._buttons.get(Shape.Line) ?? null)
      this._buttons.set(shape, button)
      row.append(button)
    }
    this.set_child(row)
    // A button does not know of a popover on it and would go without it.
    signalsOf(this).connect(this, 'closed', () => this.unparent())
  }

  /** `shape` is the one in hand. */
  open(over: Gtk.Widget, shape: Shape, position: Gtk.PositionType): void {
    if (!this.get_parent()) this.set_parent(over)
    this.set_position(position)
    this.set_halign(this._isOutside(over) ? Gtk.Align.START : Gtk.Align.FILL)
    const button = this._buttons.get(shape)
    button?.set_active(true)
    this.popup()
    button?.grab_focus()
  }

  /** Whether it would begin left of the window, in the middle over a button near its edge. */
  private _isOutside(over: Gtk.Widget): boolean {
    const root = over.get_root()
    const [, area] = root ? over.compute_bounds(root) : [false, null]
    // The popover itself has no size while it is hidden.
    const width = (this.get_child()?.measure(Gtk.Orientation.HORIZONTAL, -1)[1] ?? 0) + 2 * RIM
    return !!area && area.get_x() + (area.get_width() - width) / 2 < 0
  }

  private _buttonFor(shape: Shape): Gtk.ToggleButton {
    const name = nameOfShape(shape)
    const button = new Gtk.ToggleButton({
      child: new Gtk.Image({ iconName: iconOfShape(shape), pixelSize: 20 }),
      tooltipText: name,
      widthRequest: 44,
      heightRequest: 44,
      cssClasses: ['flat', 'drawing-tool'],
    })
    button.update_property([Gtk.AccessibleProperty.LABEL], [name])
    signalsOf(this).connect(button, 'clicked', () => {
      this.popdown()
      this.emit('chosen', shape)
    })
    return button
  }
}

GObject.type_ensure(ShapeChoice.$gtype)

const ICONS: Readonly<Record<Shape, string>> = {
  [Shape.Line]: 'shape-line-symbolic',
  [Shape.Box]: 'shape-box-symbolic',
  [Shape.FullBox]: 'shape-box-full-symbolic',
  [Shape.Circle]: 'shape-circle-symbolic',
  [Shape.FullCircle]: 'shape-circle-full-symbolic',
}

export function iconOfShape(shape: Shape): string {
  return ICONS[shape]
}

export function nameOfShape(shape: Shape): string {
  const names: Readonly<Record<Shape, string>> = {
    [Shape.Line]: _('Line'),
    [Shape.Box]: _('Box'),
    [Shape.FullBox]: _('Full box'),
    [Shape.Circle]: _('Circle'),
    [Shape.FullCircle]: _('Full circle'),
  }
  return names[shape]
}
