import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { Condition } from '@pixelrpg/engine'
import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { ConditionEditor } from './condition-editor.ts'
import { whenSentence } from './condition-model.ts'
import { conditionText } from './condition-summary.ts'
import { itemDisplayName } from './item-picker.model.ts'
import { personLabel } from './person-picker-row.ts'
import { answeredLabel } from './question-picker-rows.ts'
import { taskLabel } from './task-picker-row.ts'
import { sayGone } from './keep-focus.ts'
import { gettext as _ } from 'gettext'

const DIALOG_WIDTH = 420
const DIALOG_HEIGHT = 520

export interface ConditionDialogOptions {
  readonly title: string
  readonly condition: Condition | undefined
  readonly refOptions: ComponentRefOptions
  onChanged(condition: Condition): void
  onClosed(): void
  /** What stands below the condition: a way to do without one. */
  readonly foot?: Adw.PreferencesGroup
}

/** The dialog a "When …" row opens, for as long as somebody has it open. */
export class ConditionDialog {
  private readonly _editor = new ConditionEditor()
  private readonly _dialog: Adw.Dialog

  constructor(parent: Gtk.Widget, { title, condition, refOptions, onChanged, onClosed, foot }: ConditionDialogOptions) {
    this._editor.setRefOptions(refOptions)
    this._editor.setCondition(condition)
    signalsOf(this._editor).connect(this._editor, 'condition-changed', (_w: ConditionEditor, json: string) =>
      onChanged(JSON.parse(json) as Condition),
    )
    const page = new Adw.PreferencesPage()
    page.add(this._editor)
    if (foot) page.add(foot)
    const view = new Adw.ToolbarView({ content: page })
    view.add_top_bar(new Adw.HeaderBar())
    this._dialog = new Adw.Dialog({ title, contentWidth: DIALOG_WIDTH, contentHeight: DIALOG_HEIGHT })
    this._dialog.set_child(view)
    this._dialog.connect('closed', onClosed)
    discardWhenClosed(this._dialog).present(parent)
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._editor.setRefOptions(options)
  }

  /** Follow what somebody else does to the condition. */
  setCondition(condition: Condition): void {
    this._editor.setCondition(condition)
  }

  close(): void {
    this._dialog.close()
  }

  /** What it was about is gone: say so and close. */
  leave(): void {
    sayGone(this._dialog, this._dialog.title, undefined, false)
    this._dialog.force_close()
  }
}

/** A condition as one "When …" sentence, with the names of this game. */
export function whenWords(condition: Condition | undefined, refOptions: ComponentRefOptions): string {
  return whenSentence(
    condition,
    (refOptions.flags ?? []).map(({ value, label, kind }) => ({ value, label, kind })),
    conditionText(),
    (id) => itemDisplayName(refOptions.items ?? [], id, _('Missing item')),
    (id) => personLabel(refOptions, id),
    (id) => taskLabel(refOptions, id),
    (leaf) => answeredLabel(refOptions, leaf),
  )
}
