import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { ComponentData, EntityState } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import type { ComponentRefOptions } from './component-inspector.ts'
import { StatePictureRow } from './state-picture-row.ts'
import { WhenRow } from './when-row.ts'

/** Typed view of the signals {@link StateCard} registers. */
export interface StateCardSignals extends Adw.PreferencesGroup.SignalSignatures {
  'condition-changed': (conditionJson: string) => void
  /** The `visual` it has of its own from now on; `''` for none, so that it looks as usual. */
  'look-changed': (lookJson: string) => void
}

export interface StateCardOptions {
  readonly refOptions: ComponentRefOptions
  /** What the thing looks like otherwise; `null` where nobody sees it. */
  readonly usual: ComponentData | null
  readonly fullView: boolean
  /** The state belongs to what the thing is one of, so it is only shown here. */
  readonly isFixed: boolean
}

/** What the row of the state `id` goes by, for `revealNamed`. */
export const stateRowName = (id: string): string => `state-row-${id}`

/** What a page calls a state. `open` is the one the ready-made chest, door and gate use. */
export const stateTitle = (id: string): string => (id === 'open' ? _('Opened') : id)

/**
 * One state of a thing as a card: the state's name, a "When …" sentence
 * that reads its condition back (the same summary source as the condition
 * editor), what the thing looks like then, and — during a test run only — an
 * "Active now" badge on the state the engine resolved. The sentence is a {@link WhenRow}.
 */
export class StateCard extends Adw.PreferencesGroup {
  private readonly _row: WhenRow
  private readonly _picture: StatePictureRow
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
        Signals: {
          'condition-changed': { param_types: [GObject.TYPE_STRING] },
          'look-changed': { param_types: [GObject.TYPE_STRING] },
        },
      },
      StateCard,
    )
  }

  declare connect: GObject.SignalMethods<this, StateCardSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, StateCardSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, StateCardSignals>['emit']

  constructor(state: EntityState, { refOptions, usual, fullView, isFixed }: StateCardOptions) {
    super({ title: stateTitle(state.id) })
    this._row = new WhenRow(
      this.get_title(),
      state.when,
      refOptions,
      (next) => this.emit('condition-changed', JSON.stringify(next)),
      isFixed,
    )
    this.set_header_suffix(this._badge)
    this._row.add_css_class('state-card-row')
    this._row.set_name(stateRowName(state.id))
    this.add(this._row)
    this._picture = new StatePictureRow(refOptions, { fullView, isFixed }, (look) =>
      this.emit('look-changed', look ? JSON.stringify(look) : ''),
    )
    this.add(this._picture.row)
    this._picture.show(state, usual)
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._row.setRefOptions(options)
    this._picture.setRefOptions(options)
  }

  /** Follow a change that was made elsewhere. A state gets or loses its condition only with a new card. */
  setState(state: EntityState, usual: ComponentData | null): void {
    if (state.when) this._row.setCondition(state.when)
    this._picture.show(state, usual)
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
