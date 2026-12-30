import type { GameProjectData } from '../types/data/index.ts'
import { MAX_SEATS } from '../utils/seats.ts'

/** The id the project names for player number `player`, also one that is gone; `null` for none. */
export function heroOfPlayer(
  { playerActorId, moreHeroes }: Pick<GameProjectData, 'playerActorId' | 'moreHeroes'>,
  player: number,
): string | null {
  const id = player === 1 ? playerActorId : Array.isArray(moreHeroes) ? moreHeroes[player - 2] : undefined
  return (typeof id === 'string' && id) || null
}

/** The ids of everybody a player is. */
export function heroIds(project: Pick<GameProjectData, 'playerActorId' | 'moreHeroes'>): ReadonlySet<string> {
  return new Set(Array.from({ length: MAX_SEATS }, (_, i) => heroOfPlayer(project, i + 1)).filter((id) => id !== null))
}
