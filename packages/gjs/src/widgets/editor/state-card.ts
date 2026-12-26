import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Condition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { signalsOf } from '../../utils/discard.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { ConditionDialog, whenWords } from './condition-dialog.ts'

/** Typed view of the signals {@link StateCard} registers. */
export interface StateCardSignals extends Adw.PreferencesGroup.SignalSignatures {
  'condition-changed': (conditionJson: string) => void
}

/** What the row of the state `id` goes by, for `revealNamed`. */
export const stateRowName = (id: string): string => `state-row-${id}`

/**
 * One state of a thing as a card: the state's name, a "When …" sentence
 * that reads its condition back (the same summary source as the condition
 * editor), and — during a test run only — an "Active now" badge on the
 * state the engine resolved. Tapping the sentence opens the
 * {@link ConditionDialog}; a state without a condition has
 * only the sentence "switched on by an action" and nothing to edit.
 */
export class StateCard extends Adw.PreferencesGroup {
  private _condition: Condition | undefined
  private _refOptions: ComponentRefOptions = {}
  /** The open dialog, which follows what somebody else does to the condition. */
  private _open: ConditionDialog | null = null
  private _row = new Adw.ActionRow({ titleLines: 0, useMarkup: false })
  private _badge = new Gtk.Label({
    label: _('Active now'),
    visible: false,
    valign: Gtk.Align.CENTER,
    ellipsize: 3,
    cssClasses: ['state-active-badge'],
  })

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgStateCard',
        Signals: { 'condition-changed': { param_types: [GObject.TYPE_STRING] } },
      },
      StateCard,
    )
  }

  declare connect: GObject.SignalMethods<this, StateCardSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, StateCardSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, StateCardSignals>['emit']

  constructor(stateId: string, condition: Condition | undefined, refOptions: ComponentRefOptions) {
    // `open` is the state the ready-made chest, door and gate use.
    super({ title: stateId === 'open' ? _('Opened') : stateId })
    this._condition = condition
    this._refOptions = refOptions
    this.set_header_suffix(this._badge)
    this._row.add_css_class('state-card-row')
    this._row.set_name(stateRowName(stateId))
    if (condition !== undefined) {
      this._row.set_activatable(true)
      this._row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
      signalsOf(this).connect(this._row, 'activated', () => this._presentEditor())
    }
    this.add(this._row)
    this._refreshSentence()
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._refOptions = options
    this._open?.setRefOptions(options)
    this._refreshSentence()
  }

  /** Follow a change that was made elsewhere. A state gets or loses its condition only with a new card. */
  setCondition(condition: Condition): void {
    this._condition = condition
    this._open?.setCondition(condition)
    this._refreshSentence()
  }

  /** The state is gone: say so if somebody has its dialog open, and close that. */
  leave(): void {
    this._open?.leave()
  }

  /** Show or hide the "Active now" badge; the host calls this only during a run. */
  setActive(active: boolean): void {
    this._badge.set_visible(active)
  }

  private _refreshSentence(): void {
    this._row.set_title(whenWords(this._condition, this._refOptions))
  }

  private _presentEditor(): void {
    this._open = new ConditionDialog(this, {
      title: this.get_title(),
      condition: this._condition,
      refOptions: this._refOptions,
      onChanged: (condition) => {
        this._condition = condition
        this._refreshSentence()
        this.emit('condition-changed', JSON.stringify(condition))
      },
      onClosed: () => {
        this._open = null
      },
    })
  }
}
