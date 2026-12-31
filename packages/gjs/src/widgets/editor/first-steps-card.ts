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

/** What `slim-bar.css` leaves on both sides of the word of a button. */
const WORD_PADDING_PX = 10

function nameIt(widget: Gtk.Widget, name: string): void {
  widget.update_property([Gtk.AccessibleProperty.LABEL], [name])
}

/**
 * The next of the first tasks, with "Show me" and an "×" that folds it to a
 * pill. Pure view: the host hands it the task and hears what was pressed.
 */
export class FirstStepsCard extends Adw.Bin {
  declare _card: Gtk.Box
  declare _stack: Gtk.Stack
  declare _task_label: Gtk.Label
  declare _help_button: Gtk.Button
  declare _pill_button: Gtk.Button

  private _shown: FirstStepsTask | null = null
  private _spoken = ''
  private _helpHasWord = true

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgFirstStepsCard',
        Template,
        InternalChildren: ['stack', 'card', 'task_label', 'help_button', 'pill_button'],
        Properties: {
          sentence: GObject.ParamSpec.string(
            'sentence',
            'Sentence',
            'The count and the task',
            GObject.ParamFlags.READABLE,
            '',
          ),
          count: GObject.ParamSpec.string('count', 'Count', 'Which task it is, "2/5"', GObject.ParamFlags.READABLE, ''),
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
    return this._shown ? `${this._shown.number}/${this._shown.total}` : ''
  }

  /** The count as one says it. */
  private get _spokenCount(): string {
    const { _shown: shown } = this
    // Translators: which of the first tasks this is, "2 of 5", for a screen reader.
    return shown ? _('%d of %d').replace('%d', String(shown.number)).replace('%d', String(shown.total)) : ''
  }

  private get _spokenSentence(): string {
    return this._shown ? `${this._spokenCount} · ${this._shown.task}` : ''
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
    nameIt(this._task_label, this._spokenSentence)
    nameIt(this._pill_button, `${_('First steps')} · ${this._spokenCount}`)
    this._stack.set_visible_child_name(task.folded ? 'pill' : 'card')
    // The button that was pressed is gone: its counterpart takes the focus.
    if (hadFocus && wasFolded !== task.folded) this.focusButton()
    this._speak()
  }

  /**
   * One line, if there is a way: where the word of the button would push the task into a
   * second one, the button has an icon. A task that is longer still wraps.
   */
  fitInto(widthPx: number): void {
    const natural = (widget: Gtk.Widget): number => widget.measure(Gtk.Orientation.HORIZONTAL, -1)[1]
    const word = _('Show me')
    const [wordPx] = this._help_button.create_pango_layout(word).get_pixel_size()
    const needs = natural(this._card) - natural(this._help_button) + wordPx + 2 * WORD_PADDING_PX
    const hasWord = needs <= widthPx
    // Only on a change: this is asked at every layout, and a new child asks for the next one.
    if (hasWord === this._helpHasWord) return
    this._helpHasWord = hasWord
    if (hasWord) this._help_button.set_label(word)
    else this._help_button.set_icon_name('find-location-symbolic')
    this._help_button.set_tooltip_text(hasWord ? null : word)
    nameIt(this._help_button, word)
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
    if (!this.get_mapped() || this._shown?.folded || this._spoken === this._spokenSentence) return
    this._spoken = this._spokenSentence
    this.announce(this._spoken, Gtk.AccessibleAnnouncementPriority.MEDIUM)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._speak()
  }
}

GObject.type_ensure(FirstStepsCard.$gtype)
