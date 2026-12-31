import { gettext as _ } from 'gettext'
import { choicePickerRow, type PickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { findThing, type ThingWords, thingEntries } from './thing-picker.model.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'

const thingWords = (): ThingWords => ({
  unnamed: _('Thing without a name'),
  // Translators: a heading in the list of things, above grass, stones and the like, which do nothing.
  scenery: _('Only to look at'),
  // Translators: where a thing is, to tell two of the same name apart; %1$s is the map, %2$s and %3$s count tiles from the left and the top.
  at: (mapName, x, y) => fillPlaceholders(_('%1$s, at %2$s, %3$s'), mapName, x, y),
})

/**
 * "Which thing?" for an action: the chosen thing by name and map, a "⋯" menu
 * that clears it, and on a tap every thing on the maps, those of the list's
 * own map first. No id is typed or shown.
 */
export function thingPickerRow(
  refOptions: ComponentRefOptions,
  title: string,
  current: string,
  onPick: (placementId: string) => void,
  place?: string,
): PickerRow {
  const entries = () => thingEntries(refOptions.placements ?? [], thingWords(), refOptions.currentMap?.id)
  return choicePickerRow({
    title,
    current,
    describe: (id) => {
      if (!id) return _('Not chosen yet')
      const thing = findThing(refOptions.placements ?? [], id, refOptions.currentMap?.id)
      if (!thing) return _('This thing was removed')
      return `${thing.label || thingWords().unnamed} · ${thing.mapName}`
    },
    choices: entries,
    emptyText: _('There are no things on the maps yet.'),
    onPick,
    place,
  })
}
