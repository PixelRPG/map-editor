import type { DiscoveredService } from './lan-discovery-parse.ts'

/** How a guest gets from their copy of a game back into the friend's. */
export interface WayBack {
  code: string
  /** Whose game it is, as far as it is known. */
  who: string | null
  game: string
  /** They said that they want to go on without the friend. */
  alone: boolean
}

/** A friend who stopped sharing and began again has another code, so their name and the game's count as well. */
export function leadsBack({ code, who, game }: WayBack, { txt }: Pick<DiscoveredService, 'txt'>): boolean {
  return txt.room === code || (who !== null && txt.host === who && txt.project === game)
}
