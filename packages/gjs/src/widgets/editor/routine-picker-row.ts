import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'
import type { ListPlace } from './action-list-path.model.ts'
import { choicePickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { promptNewRoutine } from './new-routine-dialog.ts'
import { existingRoutineId, RoutineProblem, routineProblem } from './routine-picker.model.ts'

/** Why a routine is dimmed in the picker. */
function blockedReason(problem: RoutineProblem): string {
  switch (problem) {
    case RoutineProblem.Asks:
      return _('Asks a question, and one is already open here')
    case RoutineProblem.RunsItself:
      return _('It would run itself')
  }
}

/** What the card of an already picked routine says about a problem. */
export function routineWarning(problem: RoutineProblem): string {
  switch (problem) {
    case RoutineProblem.Asks:
      return _('This routine asks a question, and one is already open here. The game skips it.')
    case RoutineProblem.RunsItself:
      return _('This routine would run itself. The game skips it.')
  }
}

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
 * The routine picker row of a "Run a routine" action: the chosen routine by
 * name, a "⋯" menu that clears it, and on a tap the project's routines plus
 * "New routine…". A routine a run would skip at `place` is dimmed and says
 * why. `host` is the routine the list belongs to, or `null`. `onMade` hears
 * about a new one, after `onPick` and once the chooser is gone.
 */
export function routinePickerRow(
  refOptions: ComponentRefOptions,
  current: string,
  place: ListPlace,
  host: string | null,
  onPick: (routineId: string) => void,
  rowPlace?: string,
  onMade?: (routineId: string) => void,
): Adw.ActionRow {
  const routines = () => refOptions.routines ?? []
  const create = refOptions.createRoutine
  return choicePickerRow({
    title: _('Routine'),
    current,
    describe: (id) => {
      if (!id) return _('Not chosen yet')
      return routines().find((r) => r.value === id)?.label ?? _('This routine was removed')
    },
    choices: () =>
      routines().map((r) => {
        const problem = routineProblem(r, place, host)
        return { value: r.value, label: r.label, ...(problem ? { blocked: blockedReason(problem) } : {}) }
      }),
    emptyText: _('There are no routines yet.'),
    add: create
      ? {
          title: _('New routine…'),
          run: (anchor, picked) => {
            void promptNewRoutine(anchor).then((name) => {
              if (!name) return
              // A name that is already a routine picks that one, unless it may not stand here.
              const existing = routines().find((r) => r.value === existingRoutineId(name, routines()))
              if (existing) {
                if (!routineProblem(existing, place, host)) picked(existing.value)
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
