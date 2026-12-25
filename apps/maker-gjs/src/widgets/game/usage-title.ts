import { gettext as _ } from 'gettext'

import type { UsageOwnerRow } from '../../services/usage-owner.model.ts'

/** The title of a "Used in" row: a thing by its name, an item, a routine or a task with the word that tells it apart from one. */
export function usageTitle(owner: Pick<UsageOwnerRow, 'ownerKind' | 'ownerName'>): string {
  switch (owner.ownerKind) {
    case 'thing':
      return owner.ownerName
    case 'item':
      // Translators: what happens when the player uses an item; %s is the item's name.
      return _('Using “%s”').replace('%s', () => owner.ownerName)
    case 'routine':
      // Translators: a routine is a named list of actions; %s is its name.
      return _('Routine “%s”').replace('%s', () => owner.ownerName)
    case 'task':
      // Translators: a task is something there is to do in the game; %s is its title.
      return _('Task “%s”').replace('%s', () => owner.ownerName)
    case 'map':
    case 'area':
    case 'game':
      return owner.ownerName
  }
}
