import type Adw from '@girs/adw-1'
import type { FlagKind } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import { type ChoiceMaker, choicePickerRow, type PickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { cleanNewFlagName, existingFlagId, type FlagChoice, flagPickerOptions } from './flag-picker.model.ts'
import { returnTo } from './keep-focus.ts'
import { promptNewFlag } from './new-flag-dialog.ts'

/**
 * The flag picker row both the action list and the condition editor use:
 * on a tap the project's flags by name, "New…" first, and last what each door
 * or chest remembers for itself. Picking "New…" asks for a name, a kind and a
 * scope, creates the flag through the host and picks it; the value handed to
 * `onPick` is always the flag's id, never its name.
 *
 * `onlyKind` narrows the list (and fixes the kind a new flag gets); the
 * currently held flag stays listed so a row never silently changes it.
 * `onPick(id, created)` runs for a pick from the list (`created` false) and
 * for a flag made through "New…" (`created` true) — the latter is when the
 * host is about to re-send the options, so the caller rebuilds then.
 */
export function flagPickerRow(
  refOptions: ComponentRefOptions,
  current: string,
  onlyKind: FlagKind | undefined,
  onPick: (flagId: string, created: boolean) => void,
  place?: string,
): Adw.ActionRow {
  const flags = (refOptions.flags ?? []).filter((f) => !onlyKind || f.kind === onlyKind || f.value === current)
  const options = flagPickerOptions(flags, {
    // Translators: what a door or a chest remembers for itself; %s is like “Door is open”.
    own: (label) => _('%s, each on its own').replace('%s', () => label),
  })
  let made: string | null = null
  const picker: PickerRow = choicePickerRow({
    title: _('What'),
    current,
    place,
    describe: (id) => {
      if (!id) return _('Not chosen yet')
      return options.find(({ value }) => value === id)?.label ?? _('Not there any more')
    },
    choices: () => options,
    emptyText: _('The game remembers nothing yet.'),
    add:
      refOptions.createFlag &&
      newFlagMaker(
        () => picker.row,
        refOptions.createFlag,
        flags,
        onlyKind,
        (id) => (made = id),
      ),
    addFirst: true,
    onPick: (id) => {
      const back = returnTo(picker.row)
      onPick(id, id === made)
      back()
    },
  })
  return picker.row
}

/** "New…": `onMade` hears of a flag before it is picked. */
function newFlagMaker(
  row: () => Adw.ActionRow,
  create: NonNullable<ComponentRefOptions['createFlag']>,
  flags: readonly FlagChoice[],
  onlyKind: FlagKind | undefined,
  onMade: (flagId: string) => void,
): ChoiceMaker {
  return {
    title: _('New…'),
    run(anchor, picked) {
      void promptNewFlag(anchor, onlyKind).then((chosen) => {
        if (!chosen) return
        // Making one draws the rows anew before it is picked.
        const back = returnTo(row())
        // A name that is already a flag picks that flag: two flags of one name would read as one.
        const known = existingFlagId(chosen.name, flags)
        const id =
          known ?? (cleanNewFlagName(chosen.name, flags) ? create(chosen.name, chosen.kind, chosen.scope) : null)
        if (!id) return
        if (!known) onMade(id)
        picked(id)
        back()
      })
    },
  }
}
