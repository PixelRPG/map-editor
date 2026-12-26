import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import { choicePickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { promptNewRoutine } from './new-routine-dialog.ts'
import { existingRoutineId, runsItself } from './routine-picker.model.ts'

/** A dialog that slides away hands out the focus once more at its end; what opens before that loses it. */
function whenGone(dialog: Gtk.Widget, then: () => void): void {
  if (!dialog.get_mapped()) {
    then()
    return
  }
  const gone = dialog.connect('unmap', () => {
    dialog.disconnect(gone)
    then()
  })
}

/**
 * The routine picker row of a "Play a scene" action: the chosen routine by
 * name, a "⋯" menu that clears it, and on a tap the project's routines plus
 * "New scene…". A routine that would come back to `host`, the
 * routine the list belongs to, is dimmed and says so. `onMade` hears
 * about a new one, after `onPick` and once the chooser is gone.
 */
export function routinePickerRow(
  refOptions: ComponentRefOptions,
  current: string,
  host: string | null,
  onPick: (routineId: string) => void,
  rowPlace?: string,
  onMade?: (routineId: string) => void,
): Adw.ActionRow {
  const routines = () => refOptions.routines ?? []
  const create = refOptions.createRoutine
  return choicePickerRow({
    title: _('Scene'),
    current,
    describe: (id) => {
      if (!id) return _('Not chosen yet')
      return routines().find((r) => r.value === id)?.label ?? _('This scene was removed')
    },
    choices: () =>
      routines().map((r) => ({
        value: r.value,
        label: r.label,
        ...(runsItself(r, host) && { blocked: _('It would run itself') }),
      })),
    emptyText: _('There are no scenes yet.'),
    add: create
      ? {
          title: _('New scene…'),
          run: (anchor, picked) => {
            void promptNewRoutine(anchor).then((name) => {
              if (!name) return
              // A name that is already a routine picks that one, unless it may not stand here.
              const existing = routines().find((r) => r.value === existingRoutineId(name, routines()))
              if (existing) {
                if (!runsItself(existing, host)) picked(existing.value)
                return
              }
              const id = create(name)
              if (!id) return
              picked(id)
              if (onMade) whenGone(anchor, () => onMade(id))
            })
          },
        }
      : undefined,
    onPick,
    place: rowPlace,
  }).row
}
