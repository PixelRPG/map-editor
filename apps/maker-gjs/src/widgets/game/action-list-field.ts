import type { ActionData } from '@pixelrpg/engine'
import { type ComponentRefOptions, EventActionListEditor, signalsOf } from '@pixelrpg/gjs'

/**
 * An action list inside a dialog of the Game page (what using an item does,
 * a routine's actions): the same editor and pages as a thing's list, fed a
 * plain list and handing back a plain list.
 */
export function actionListField(options: {
  /** False for a list that may not ask anything (an item's use). */
  readonly questions?: boolean
  /** False while the dialog holds an unsaved draft: no row leads away from it. */
  readonly mayLeave?: boolean
  readonly title: string
  readonly emptyText: string
  /** The name the trail of every page starts with. */
  readonly ownerName: string
  /** The routine this list is the body of, so it cannot be made to run itself. */
  readonly routineId?: string
  /** Whether the numbers behind a "Goes to" show. */
  readonly fullView: boolean
  readonly refOptions: ComponentRefOptions
  readonly actions: readonly ActionData[]
  onChange(actions: ActionData[]): void
}): EventActionListEditor {
  const editor = new EventActionListEditor({
    questions: options.questions ?? true,
    mayLeave: options.mayLeave,
    title: options.title,
    emptyText: options.emptyText,
  })
  editor.setFullView(options.fullView)
  editor.setOwnerName(options.ownerName)
  if (options.routineId) editor.setRoutineId(options.routineId)
  editor.setRefOptions(options.refOptions)
  editor.setData({ type: 'actions', actions: options.actions } as never)
  signalsOf(editor).connect(editor, 'data-changed', (_e, json) => {
    options.onChange((JSON.parse(json) as { actions: ActionData[] }).actions)
  })
  return editor
}
