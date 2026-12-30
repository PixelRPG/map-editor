import type { RuntimeSnapshot } from '../../packages/engine/src/engine/runtime-snapshot.ts'
import type { Walker } from '../../packages/engine/src/utils/harvest-game.fixture.ts'
import type { Hands, PlayedPage } from './player.mjs'

export interface HarvestChild extends Walker {
  /** Read and answer until the game leaves the hero to the player; without `waits` also until it is another one's turn. */
  settle(options?: { waits?: boolean }): Promise<void>
  /** Be on that map: another player has gone through the door. */
  arrive(map: string): Promise<void>
}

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
