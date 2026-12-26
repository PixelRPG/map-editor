import Adw from '@girs/adw-1'
import { gettext as _ } from 'gettext'
import { comboRow, type RowOption } from '../common/preference-rows.ts'
import type { ComponentRefOptions } from './component-inspector.ts'

/** What the task `taskId` says, for the sentence of a condition. */
export function taskLabel({ tasks = [] }: ComponentRefOptions, taskId: string): string {
  return tasks.find(({ value }) => value === taskId)?.label ?? _('Missing task')
}

/** Which task a condition asks about, by what it says; without any task, where they are made. */
export function taskPickerRow(
  refOptions: ComponentRefOptions,
  current: string,
  onPick: (taskId: string) => void,
): Adw.ActionRow {
  if (!current && !refOptions.tasks?.length) {
    return new Adw.ActionRow({
      title: _('Your game has no tasks yet'),
      subtitle: _('You make them in Game › Tasks.'),
      titleLines: 0,
      subtitleLines: 0,
    })
  }
  const options: RowOption[] = [...(refOptions.tasks ?? [])]
  if (!options.some(({ value }) => value === current)) {
    options.unshift({ value: current, label: current ? _('Missing task') : _('Not chosen yet') })
  }
  return comboRow(_('Task'), options, current, onPick)
}
