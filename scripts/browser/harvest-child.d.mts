import type { RuntimeSnapshot } from '../../packages/engine/src/engine/runtime-snapshot.ts'
import type { Walker } from '../../packages/engine/src/utils/harvest-game.fixture.ts'
import type { Hands, PlayedPage } from './player.mjs'

export interface HarvestChild extends Walker {
  /** Read and answer until the game leaves the hero to the player; without `waits` also until it is another one's turn. */
  settle(options?: { waits?: boolean }): Promise<void>
}

/** Row by row which tiles of the map one can step on (`.`) and which not (`#`); `null` before there is a map. */
export function groundOf(page: PlayedPage): Promise<{ readonly open: readonly string[] } | null>

export function child(
  page: PlayedPage,
  picture: () => Promise<void>,
  hands?: Hands,
  options?: {
    handsOf?: (run: RuntimeSnapshot) => Hands | null
    place?: { mapId: string | null; readonly met: Set<string> }
    guess?: (ids: readonly string[]) => string
    goesBack?: boolean
  },
): Promise<HarvestChild>
