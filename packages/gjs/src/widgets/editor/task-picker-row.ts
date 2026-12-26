import type Adw from '@girs/adw-1'
import { gettext as _ } from 'gettext'
import { choicePickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'

/** What the task `taskId` says, for the sentence of a condition. */
export function taskLabel({ tasks = [] }: ComponentRefOptions, taskId: string): string {
  return tasks.find(({ value }) => value === taskId)?.label ?? _('Missing task')
}

/** Which task a condition asks about, by what it says. */
export function taskPickerRow(
  refOptions: ComponentRefOptions,
  current: string,
  onPick: (taskId: string) => void,
): Adw.ActionRow {
  return choicePickerRow({
    title: _('Task'),
    current,
    describe: (id) => (id ? taskLabel(refOptions, id) : _('Not chosen yet')),
    choices: () => refOptions.tasks ?? [],
    emptyText: _('There are no tasks yet.'),
    clearable: false,
    onPick,
  }).row
}
