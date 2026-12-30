import type { GameProjectData } from '../types/data/index.ts'
import { MAX_SEATS } from '../utils/seats.ts'

/** The system whose settings say how many can play together. */
export const GAME_UI = 'game-ui'

/** `gameSystems['game-ui'].config.players`: how many can play together at one device. Anything but 1 to 4 means one. */
export function mostPlayers(said: unknown): number {
  return typeof said === 'number' && Number.isInteger(said) && said >= 1 && said <= MAX_SEATS ? said : 1
}

/** How many can play this game together. */
export function playersOf({ gameSystems }: Pick<GameProjectData, 'gameSystems'>): number {
  return mostPlayers(gameSystems?.[GAME_UI]?.config?.players)
}
