import type Adw from '@girs/adw-1'
import { gettext as _ } from 'gettext'
import { comboRow, type RowOption } from '../common/preference-rows.ts'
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
): Adw.ComboRow {
  const options: RowOption[] = [...(refOptions.tasks ?? [])]
  if (!options.some(({ value }) => value === current)) {
    options.unshift({ value: current, label: current ? _('Missing task') : _('Not chosen yet') })
  }
  return comboRow(_('Task'), options, current, onPick)
}
