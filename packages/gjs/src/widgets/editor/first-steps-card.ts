import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import Template from './first-steps-card.blp'

/** One task as the card shows it; `task` is translated already. */
export interface FirstStepsTask {
  task: string
  number: number
  total: number
  folded: boolean
}

/** Typed view of the signals {@link FirstStepsCard} registers. */
export interface FirstStepsCardSignals extends Adw.Bin.SignalSignatures {
  'help-requested': () => void
  'folded-changed': (folded: boolean) => void
}

/**
 * The next of the first tasks, with "Show me" and an "×" that folds it to a
 * pill. Pure view: the host hands it the task and hears what was pressed.
 */
export class FirstStepsCard extends Adw.Bin {
  declare _stack: Gtk.Stack
  declare _task_label: Gtk.Label
  declare _help_button: Gtk.Button
  declare _pill_button: Gtk.Button

  private _shown: FirstStepsTask | null = null
  private _spoken = ''

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgFirstStepsCard',
        Template,
        InternalChildren: ['stack', 'task_label', 'help_button', 'pill_button'],
        Properties: {
          sentence: GObject.ParamSpec.string(
            'sentence',
            'Sentence',
            'The count and the task',
            GObject.ParamFlags.READABLE,
            '',
          ),
          count: GObject.ParamSpec.string(
            'count',
            'Count',
            'Which task it is, "2 of 5"',
            GObject.ParamFlags.READABLE,
            '',
          ),
        },
        Signals: {
          'help-requested': { param_types: [] },
          'folded-changed': { param_types: [GObject.TYPE_BOOLEAN] },
        },
      },
      FirstStepsCard,
    )
  }

  declare connect: GObject.SignalMethods<this, FirstStepsCardSignals>['connect']
  declare emit: GObject.SignalMethods<this, FirstStepsCardSignals>['emit']

  get count(): string {
    const { _shown: shown } = this
    // Translators: which of the first tasks this is, "2 of 5".
    return shown ? _('%d of %d').replace('%d', String(shown.number)).replace('%d', String(shown.total)) : ''
  }

  get sentence(): string {
    return this._shown ? `${this.count} · ${this._shown.task}` : ''
  }

  get task(): FirstStepsTask | null {
    return this._shown
  }

  /** What to show; `null` empties the card (the host hides it). */
  set task(task: FirstStepsTask | null) {
    const hadFocus = this._hasFocusWithin()
    const wasFolded = this._shown?.folded
    this._shown = task
    this.notify('count')
    this.notify('sentence')
    if (!task) return
    this._stack.set_visible_child_name(task.folded ? 'pill' : 'card')
    // The button that was pressed is gone: its counterpart takes the focus.
    if (hadFocus && wasFolded !== task.folded) this.focusButton()
    this._speak()
  }

  /** Put the keyboard on the card. */
  focusButton(): void {
    ;(this._shown?.folded ? this._pill_button : this._help_button).grab_focus()
  }

  protected _onHelp(): void {
    this.emit('help-requested')
  }

  protected _onFold(): void {
    this.emit('folded-changed', true)
  }

  protected _onUnfold(): void {
    this.emit('folded-changed', false)
  }

  private _hasFocusWithin(): boolean {
    const focus = this.get_root()?.get_focus()
    return focus?.is_ancestor(this) ?? false
  }

  /** Say a new task to a screen reader, once, when the card is there to be seen. */
  private _speak(): void {
    if (!this.get_mapped() || this._shown?.folded || this._spoken === this.sentence) return
    this._spoken = this.sentence
    this.announce(this.sentence, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._speak()
  }
}

GObject.type_ensure(FirstStepsCard.$gtype)
