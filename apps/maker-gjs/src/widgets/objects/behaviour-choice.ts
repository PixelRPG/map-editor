import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { NpcBehavior } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { asBehaviour, BEHAVIOUR_CHOICES } from '../../services/behaviour-choice.ts'

export interface BehaviourChoiceSignals extends Adw.PreferencesGroup.SignalSignatures {
  'behaviour-changed': (behaviour: string) => void
}

/**
 * "What it does" — four plain radio rows over a person's behaviour.
 *
 * An `Adw.PreferencesGroup` of `Adw.ActionRow`s rather than a toggle
 * group: four titled segments do not fit a 360 px phone, while a row
 * each keeps the words readable and the whole row is the tap target.
 * Used by the Things detail and the new-thing dialog, so both say it the
 * same way. The mapping choice ↔ data lives in `services/behaviour-choice`.
 */
export class BehaviourChoiceGroup extends Adw.PreferencesGroup {
  private readonly _checks = new Map<NpcBehavior, Gtk.CheckButton>()
  private _silent = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgBehaviourChoiceGroup',
        Signals: { 'behaviour-changed': { param_types: [GObject.TYPE_STRING] } },
      },
      BehaviourChoiceGroup,
    )
  }

  declare connect: GObject.SignalMethods<this, BehaviourChoiceSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, BehaviourChoiceSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, BehaviourChoiceSignals>['emit']

  constructor(params?: Partial<Adw.PreferencesGroup.ConstructorProps>) {
    super({ title: _('What it does'), ...params })
    let first: Gtk.CheckButton | null = null
    for (const choice of BEHAVIOUR_CHOICES) {
      const check = new Gtk.CheckButton({ valign: Gtk.Align.CENTER, group: first })
      first ??= check
      const row = new Adw.ActionRow({
        title: _(choice.title),
        subtitle: _(choice.subtitle),
        subtitleLines: 0,
        activatableWidget: check,
      })
      row.add_prefix(new Gtk.Image({ iconName: choice.icon, valign: Gtk.Align.CENTER }))
      row.add_suffix(check)
      this.add(row)
      this._checks.set(choice.value, check)
      check.connect('toggled', () => {
        if (!this._silent && check.get_active()) this.emit('behaviour-changed', choice.value)
      })
    }
  }

  /** Show `behaviour` as picked, without reporting it back. */
  setBehaviour(behaviour: NpcBehavior): void {
    this._silent = true
    try {
      this._checks.get(asBehaviour(behaviour))?.set_active(true)
    } finally {
      this._silent = false
    }
  }

  /** The pick on screen. */
  getBehaviour(): NpcBehavior {
    for (const [value, check] of this._checks) if (check.get_active()) return value
    return 'still'
  }
}

GObject.type_ensure(BehaviourChoiceGroup.$gtype)
