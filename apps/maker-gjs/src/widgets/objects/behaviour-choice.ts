import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { discard, signalsOf } from '@pixelrpg/gjs'
import { type BehaviourChoice, BEHAVIOUR_CHOICES } from '../../services/behaviour-choice.ts'

export interface BehaviourChoiceSignals extends Adw.PreferencesGroup.SignalSignatures {
  'behaviour-changed': (behaviour: string) => void
}

/**
 * "What it does" — plain radio rows, a person's four unless told otherwise.
 *
 * An `Adw.PreferencesGroup` of `Adw.ActionRow`s rather than a toggle
 * group: four titled segments do not fit a 360 px phone, while a row
 * each keeps the words readable and the whole row is the tap target.
 * "How strong it is" on an enemy's page is one as well.
 * Used by the Things detail and the new-thing dialog, so both say it the
 * same way. The mapping choice ↔ data lives in `services/behaviour-choice`.
 */
export class BehaviourChoiceGroup extends Adw.PreferencesGroup {
  private readonly _checks = new Map<string, Gtk.CheckButton>()
  private _rows: Adw.ActionRow[] = []
  private _choices: readonly BehaviourChoice[] = []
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

  constructor(
    params?: Partial<Adw.PreferencesGroup.ConstructorProps>,
    choices: readonly BehaviourChoice[] = BEHAVIOUR_CHOICES,
  ) {
    super({ title: _('What it does'), ...params })
    this.setChoices(choices)
  }

  /** Offer other choices, for a page that shows an enemy after a person. Nothing is picked then. */
  setChoices(choices: readonly BehaviourChoice[]): void {
    if (choices === this._choices) return
    this._choices = choices
    for (const row of this._rows) discard(this, row)
    this._rows = []
    this._checks.clear()
    let first: Gtk.CheckButton | null = null
    for (const choice of choices) {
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
      this._rows.push(row)
      this._checks.set(choice.value, check)
      signalsOf(check).connect(check, 'toggled', () => {
        if (!this._silent && check.get_active()) this.emit('behaviour-changed', choice.value)
      })
    }
  }

  /** What holds whichever is picked, or nothing. */
  setNote(note: string | undefined): void {
    this.set_description(note ? _(note) : null)
  }

  /** Show `behaviour` as picked, without reporting it back; none for one that is no choice. */
  setBehaviour(behaviour: string): void {
    this._silent = true
    try {
      for (const [value, check] of this._checks) check.set_active(value === behaviour)
    } finally {
      this._silent = false
    }
  }

  /** The pick on screen. */
  getBehaviour(): string {
    for (const [value, check] of this._checks) if (check.get_active()) return value
    return ''
  }
}

GObject.type_ensure(BehaviourChoiceGroup.$gtype)
