import { fillPlaceholders } from '@pixelrpg/gjs/placeholders'
import { gettext as _, ngettext } from 'gettext'

/** What a friend did to a map of the game. */
export type MapDeed = 'deleted' | 'back' | 'added'

/** In the order they are told. */
const DEEDS: readonly MapDeed[] = ['deleted', 'back', 'added']

/** The map by its name, or how many. */
function lineOf(deed: MapDeed, who: string, maps: readonly string[]): string {
  const count = maps.length
  const [one, several] = {
    // Translators: first a friend, then a map.
    deleted: [_('%s deleted the map “%s”.'), ngettext('%s deleted %d map.', '%s deleted %d maps.', count)],
    // Translators: first a friend, then a map that was deleted and is here again.
    back: [_('%s brought back the map “%s”.'), ngettext('%s brought back %d map.', '%s brought back %d maps.', count)],
    // Translators: first a friend, then a new map.
    added: [_('%s added the map “%s”.'), ngettext('%s added %d map.', '%s added %d maps.', count)],
  }[deed]
  return count === 1 ? fillPlaceholders(one, who, maps[0]) : fillPlaceholders(several, who, count)
}

/**
 * What a friend does to the maps while somebody looks at the World page, where
 * the cards come and go. Several deeds are one message for as long as it is up.
 */
export class FriendsMaps {
  private readonly told = new Map<string, { readonly deed: MapDeed; readonly name: string }>()
  private who = ''

  /** `isUp`: the last message can still be read. */
  constructor(private readonly isUp: () => boolean) {}

  /** What there is to say now that `who` did this, too. */
  tell(who: string, deed: MapDeed, mapId: string, name: string): string {
    if (who !== this.who || !this.isUp()) this.told.clear()
    this.who = who
    this.told.set(mapId, { deed, name })
    const told = [...this.told.values()]
    return DEEDS.flatMap((one) => {
      const names = told.flatMap(({ deed, name }) => (deed === one ? [name] : []))
      return names.length > 0 ? [lineOf(one, who, names)] : []
    }).join('\n')
  }
}
