import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { discardOnceGone, signalsOf } from '../../utils/discard.ts'
import { ROOM } from './movement-choice.ts'
import { FINGERTIP } from './pixel-canvas.geometry.ts'
import { keepWords } from './whole-words.ts'

/** How long a step stays, in the words of the menu. */
const STAYS = { short: 200, usual: 400, long: 1000 } as const
type Stay = keyof typeof STAYS

/** What one can do with a step from where it stands. */
export interface StepInMenu {
  /** What it is called in the row. */
  readonly name: string
  readonly ms: number
  /** Whether it can go one place earlier or later, and away. The picture itself stays the first. */
  readonly canGoEarlier: boolean
  readonly canGoLater: boolean
  readonly canRemove: boolean
}

interface StepMenuSignals extends Gtk.Popover.SignalSignatures {
  stay: (ms: number) => void
  move: (by: number) => void
  remove: () => void
}

/** How long one step of a picture stays, and its place among the others. It stays open, to go several places at once. */
export class StepMenu extends Gtk.Popover {
  private readonly _name = new Gtk.Label({ cssClasses: ['heading'] })
  private readonly _about = new Gtk.Label({ label: _('How long it is seen'), cssClasses: ['caption', 'dim-label'] })
  private readonly _stays = new Adw.ToggleGroup({ homogeneous: true })
  private readonly _earlier = this._buttonFor(_('Earlier'), () => this.emit('move', -1))
  private readonly _later = this._buttonFor(_('Later'), () => this.emit('move', 1))
  private readonly _remove = this._buttonFor(_('Delete'), () => this.emit('remove'))
  private _isShowing = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgStepMenu',
        Signals: {
          stay: { param_types: [GObject.TYPE_INT] },
          move: { param_types: [GObject.TYPE_INT] },
          remove: {},
        },
      },
      StepMenu,
    )
  }

  declare connect: GObject.SignalMethods<this, StepMenuSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, StepMenuSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, StepMenuSignals>['emit']

  /** `isBeside`: to the left of its step, where below it there is no room. */
  constructor(step: StepInMenu, isBeside: boolean) {
    super({ position: isBeside ? Gtk.PositionType.LEFT : Gtk.PositionType.BOTTOM })
    const words: Readonly<Record<Stay, string>> = {
      // Translators: how long one step of a picture that moves stays.
      short: _('Short'),
      usual: _('Normal'),
      // Translators: how long one step of a picture that moves stays.
      long: _('Long'),
    }
    for (const [name, label] of Object.entries(words)) this._stays.add(new Adw.Toggle({ name, label }))
    keepWords(this._stays, ROOM)
    this._stays.update_property([Gtk.AccessibleProperty.LABEL], [this._about.get_label()])
    this._remove.add_css_class('destructive-action')
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
    const places = new Gtk.Box({ homogeneous: true, spacing: 6 })
    for (const one of [this._earlier, this._later]) places.append(one)
    for (const one of [this._name, this._about, this._stays, places, this._remove]) box.append(one)
    this.set_child(
      new Gtk.ScrolledWindow({
        child: box,
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        propagateNaturalHeight: true,
        propagateNaturalWidth: true,
      }),
    )
    const signals = signalsOf(this)
    signals.connect(this._stays, 'notify::active-name', () => {
      const name = this._stays.get_active_name() as Stay | null
      if (name && !this._isShowing) this.emit('stay', STAYS[name])
    })
    // What it stands on does not know of it and would go without it.
    signals.connect(this, 'closed', () => {
      this.unparent()
      discardOnceGone(this)
    })
    this.showStep(step)
  }

  /** The step is another one now, or stands at another place. */
  showStep({ name, ms, canGoEarlier, canGoLater, canRemove }: StepInMenu): void {
    this._isShowing = true
    this._name.set_label(name)
    this.update_property([Gtk.AccessibleProperty.LABEL], [name])
    this._stays.set_active_name(stayOf(ms))
    this._isShowing = false
    for (const button of [this._earlier, this._later, this._remove]) button.set_visible(canRemove)
    this._earlier.set_sensitive(canGoEarlier)
    this._later.set_sensitive(canGoLater)
  }

  private _buttonFor(label: string, run: () => void): Gtk.Button {
    const button = new Gtk.Button({ label, heightRequest: FINGERTIP, cssClasses: ['flat'] })
    signalsOf(this).connect(button, 'clicked', run)
    return button
  }
}

/** A time somebody wrote into the file is the nearest of them. */
const stayOf = (ms: number): Stay => (ms < 300 ? 'short' : ms <= 600 ? 'usual' : 'long')

GObject.type_ensure(StepMenu.$gtype)
