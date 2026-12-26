import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Condition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import type { ComponentRefOptions } from './component-inspector.ts'
import { WhenRow } from './when-row.ts'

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
 * state the engine resolved. The sentence is a {@link WhenRow}.
 */
export class StateCard extends Adw.PreferencesGroup {
  private readonly _row: WhenRow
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
    this._row = new WhenRow(this.get_title(), condition, refOptions, (next) =>
      this.emit('condition-changed', JSON.stringify(next)),
    )
    this.set_header_suffix(this._badge)
    this._row.add_css_class('state-card-row')
    this._row.set_name(stateRowName(stateId))
    this.add(this._row)
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._row.setRefOptions(options)
  }

  /** Follow a change that was made elsewhere. A state gets or loses its condition only with a new card. */
  setCondition(condition: Condition): void {
    this._row.setCondition(condition)
  }

  /** The state is gone: say so if somebody has its dialog open, and close that. */
  leave(): void {
    this._row.leave()
  }

  /** Show or hide the "Active now" badge; the host calls this only during a run. */
  setActive(active: boolean): void {
    this._badge.set_visible(active)
  }
}
