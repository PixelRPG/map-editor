import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { signalsOf } from '@pixelrpg/gjs'

interface Choice<T> {
  readonly value: T
  readonly title: string
  readonly subtitle?: string
}

/** A group with a row for each of `choices`, of which one is chosen. All of them can be read at once, unlike in a dropdown. */
export function oneOfGroup<T>(
  title: string,
  choices: readonly Choice<T>[],
  chosen: T,
  onChoose: (value: T) => void,
): Adw.PreferencesGroup {
  const group = new Adw.PreferencesGroup({ title })
  let first: Gtk.CheckButton | null = null
  for (const { value, title, subtitle = '' } of choices) {
    const check = new Gtk.CheckButton({ active: value === chosen })
    if (first) check.set_group(first)
    else first = check
    const row = new Adw.ActionRow({ title, subtitle, activatableWidget: check })
    row.add_prefix(check)
    signalsOf(check).connect(check, 'toggled', () => {
      if (check.get_active()) onChoose(value)
    })
    group.add(row)
  }
  return group
}
