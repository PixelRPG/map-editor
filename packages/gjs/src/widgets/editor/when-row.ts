import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Condition } from '@pixelrpg/engine'
import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { ConditionEditor } from './condition-editor.ts'
import { whenSentence } from './condition-model.ts'
import { conditionText } from './condition-summary.ts'
import { itemDisplayName } from './item-picker.model.ts'
import { sayGone } from './keep-focus.ts'
import { personLabel } from './person-picker-row.ts'
import { taskLabel } from './task-picker-row.ts'
import { gettext as _ } from 'gettext'

const DIALOG_WIDTH = 420
const DIALOG_HEIGHT = 520

/**
 * A condition read back as a "When …" sentence. A tap opens the
 * {@link ConditionEditor} in a dialog; without a condition the row says
 * "switched on by an action" and there is nothing to edit.
 */
export class WhenRow extends Adw.ActionRow {
  private _condition: Condition | undefined
  private _refOptions: ComponentRefOptions
  /** The open dialog, which follows what somebody else does to the condition. */
  private _open: { dialog: Adw.Dialog; editor: ConditionEditor } | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgWhenRow' }, WhenRow)
  }

  /** `about` is the title of the dialog. */
  constructor(
    private readonly _about: string,
    condition: Condition | undefined,
    refOptions: ComponentRefOptions,
    private readonly _onChange: (condition: Condition) => void,
  ) {
    super({ titleLines: 0, useMarkup: false })
    this._condition = condition
    this._refOptions = refOptions
    if (condition !== undefined) {
      this.set_activatable(true)
      this.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic', valign: Gtk.Align.CENTER }))
      signalsOf(this).connect(this, 'activated', () => this.ask())
    }
    this._refreshSentence()
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._refOptions = options
    this._open?.editor.setRefOptions(options)
    this._refreshSentence()
  }

  /** Follow a change that was made elsewhere. */
  setCondition(condition: Condition): void {
    this._condition = condition
    this._open?.editor.setCondition(condition)
    this._refreshSentence()
  }

  /** The condition is gone: say so if somebody has its dialog open, and close that. */
  leave(): void {
    if (!this._open) return
    const { dialog } = this._open
    sayGone(dialog, this._about, undefined, false)
    dialog.force_close()
  }

  private _refreshSentence(): void {
    const flags = (this._refOptions.flags ?? []).map(({ value, label, kind }) => ({ value, label, kind }))
    this.set_title(
      whenSentence(
        this._condition,
        flags,
        conditionText(),
        (id) => itemDisplayName(this._refOptions.items ?? [], id, _('Missing item')),
        (id) => personLabel(this._refOptions, id),
        (id) => taskLabel(this._refOptions, id),
      ),
    )
  }

  /** Open the dialog; `then` runs once it is closed. */
  ask(then: () => void = () => {}): void {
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
      this._onChange(this._condition)
    })
    const page = new Adw.PreferencesPage()
    page.add(editor)
    const view = new Adw.ToolbarView({ content: page })
    view.add_top_bar(new Adw.HeaderBar())
    const dialog = new Adw.Dialog({ title: this._about, contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })
    dialog.set_child(view)
    this._open = { dialog, editor }
    dialog.connect('closed', () => {
      this._open = null
      then()
    })
    discardWhenClosed(dialog).present(this)
  }
}
