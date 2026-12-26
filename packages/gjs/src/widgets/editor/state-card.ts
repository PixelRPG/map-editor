import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Condition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { ConditionEditor } from './condition-editor.ts'
import { type ConditionFlag, whenSentence } from './condition-model.ts'
import { conditionText } from './condition-summary.ts'
import { itemDisplayName } from './item-picker.model.ts'
import { personLabel } from './person-picker-row.ts'
import { taskLabel } from './task-picker-row.ts'
import { sayGone } from './keep-focus.ts'

const DIALOG_WIDTH = 420
const DIALOG_HEIGHT = 520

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
 * {@link ConditionEditor} in a dialog; a state without a condition has
 * only the sentence "switched on by an action" and nothing to edit.
 */
export class StateCard extends Adw.PreferencesGroup {
  private _condition: Condition | undefined
  private _refOptions: ComponentRefOptions = {}
  /** The open dialog, which follows what somebody else does to the condition. */
  private _open: { dialog: Adw.Dialog; editor: ConditionEditor } | null = null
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
    this._open?.editor.setRefOptions(options)
    this._refreshSentence()
  }

  /** Follow a change that was made elsewhere. A state gets or loses its condition only with a new card. */
  setCondition(condition: Condition): void {
    this._condition = condition
    this._open?.editor.setCondition(condition)
    this._refreshSentence()
  }

  /** The state is gone: say so if somebody has its dialog open, and close that. */
  leave(): void {
    if (!this._open) return
    const { dialog } = this._open
    sayGone(dialog, this.get_title(), undefined, false)
    dialog.force_close()
  }

  /** Show or hide the "Active now" badge; the host calls this only during a run. */
  setActive(active: boolean): void {
    this._badge.set_visible(active)
  }

  private get _flags(): ConditionFlag[] {
    return (this._refOptions.flags ?? []).map((f) => ({ value: f.value, label: f.label, kind: f.kind }))
  }

  private _refreshSentence(): void {
    this._row.set_title(
      whenSentence(
        this._condition,
        this._flags,
        conditionText(),
        (id) => itemDisplayName(this._refOptions.items ?? [], id, _('Missing item')),
        (id) => personLabel(this._refOptions, id),
        (id) => taskLabel(this._refOptions, id),
      ),
    )
  }

  private _presentEditor(): void {
    const editor = new ConditionEditor()
    editor.setRefOptions(this._refOptions)
    editor.setCondition(this._condition)
    signalsOf(editor).connect(editor, 'condition-changed', (_w: ConditionEditor, json: string) => {
      try {
        this._condition = JSON.parse(json) as Condition
      } catch {
        return
      }
      this._refreshSentence()
      this.emit('condition-changed', json)
    })
    const page = new Adw.PreferencesPage()
    page.add(editor)
    const view = new Adw.ToolbarView({ content: page })
    view.add_top_bar(new Adw.HeaderBar())
    const dialog = new Adw.Dialog({
      title: this.get_title(),
      contentWidth: DIALOG_WIDTH,
      contentHeight: DIALOG_HEIGHT,
    })
    dialog.set_child(view)
    this._open = { dialog, editor }
    dialog.connect('closed', () => {
      this._open = null
    })
    discardWhenClosed(dialog).present(this)
  }
}
