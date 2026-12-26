import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'
import { calmNumberRow } from './number-row.ts'
import { ProjectField } from './project-field.ts'
import { TextRow } from './text-row.ts'
import { wholeChoices } from './whole-choices.ts'

/**
 * Factories for the three editable `Adw.PreferencesRow` shapes the
 * data-driven inspectors build at runtime: a text entry, a bounded
 * integer spinner and a value/label dropdown.
 *
 * Stateless module functions rather than a static-only class — each
 * returns a fresh row already wired to `onChange`, so the caller only
 * decides what to do with the value. `discard` ends that, also for a row inside
 * a group that is thrown away as a whole.
 */

/** One choice in a {@link comboRow}: the stored value and its display label. */
export interface RowOption {
  value: string
  label: string
}

/** Title and choice longer than this do not fit beside each other on a phone. */
const BESIDE_CHARS = 32

/** Free-text row; `onChange` fires when the words are finished, see {@link ProjectField}. */
export function entryRow(title: string, value: string, onChange: (value: string) => void): Adw.EntryRow {
  const row = new TextRow({ title })
  row.set_text(value)
  new ProjectField(row, { write: onChange })
  return row
}

/** On/off row; `onChange` gets the new state. */
export function switchRow(title: string, active: boolean, onChange: (active: boolean) => void): Adw.SwitchRow {
  const row = new Adw.SwitchRow({ title, active })
  signalsOf(row).connect(row, 'notify::active', () => onChange(row.get_active()))
  return row
}

/** Whole-number spinner over `[min, max]`; `onChange` gets the rounded value. */
export function spinRow(
  title: string,
  value: number,
  range: { min: number; max: number; step: number },
  onChange: (value: number) => void,
  /** How many of them behind the point; whole numbers unless said. */
  digits = 0,
): Adw.SpinRow {
  const adjustment = new Gtk.Adjustment({
    lower: range.min,
    upper: range.max,
    stepIncrement: range.step,
    value,
  })
  const row = calmNumberRow(new Adw.SpinRow({ title, adjustment, digits }))
  signalsOf(row).connect(row, 'notify::value', () => onChange(Number(row.get_value().toFixed(digits))))
  return row
}

/**
 * Dropdown over `options`. A `current` that isn't in the list leaves the
 * row on its first entry — which is how callers surface a "(None)" state
 * without a separate sentinel.
 */
export function comboRow(
  title: string,
  options: readonly RowOption[],
  current: string,
  onChange: (value: string) => void,
): Adw.ComboRow {
  const values = options.map((o) => o.value)
  const labels = options.map((o) => o.label)
  // A long choice stands under the title, where it wraps: beside it, it is cut.
  const useSubtitle = labels.some((label) => title.length + label.length > BESIDE_CHARS)
  // `useSubtitle` before the model: the other way round the first choice is not shown.
  const row = wholeChoices(new Adw.ComboRow({ title, useSubtitle, model: Gtk.StringList.new(labels) }))
  const initial = values.indexOf(current)
  if (initial >= 0) row.set_selected(initial)
  signalsOf(row).connect(row, 'notify::selected', () => {
    const i = row.get_selected()
    if (i >= 0 && i < values.length) onChange(values[i])
  })
  return row
}
