/** A field with things that can be carried away, for the specs about it. */

import type { Actor } from 'excalibur'
import {
  CarriesComponent,
  GameSaveStateComponent,
  HudStateComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { slotOfPlayer } from '../game-systems/hud-slot-spec.ts'
import { bodyOf } from '../services/body-name.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { play } from './seated-rig.ts'
import type { Field, Tile } from './two-heroes-rig.ts'

export const stone = (id: string, at: Tile, ...more: readonly unknown[]) => ({
  id,
  at,
  components: [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'carriable' }, ...more],
})

export async function carryField(others: string[] = [], ground: Partial<Field> = {}) {
  const game = await play(others, { ...ground, canCarry: true })
  const thing = (placementId: string): Actor | null => bodyOf(game.scene(), { placementId })
  const pcOf = (playerId: string) => game.heroOf(playerId).get(PlayerActorComponent)
  return {
    ...game,
    thing,
    /** `playerId` stands there and looks that way. */
    stand(playerId: string, at: Tile, facing: Facing) {
      game.put(playerId, at)
      pcOf(playerId).facing = facing
      game.frame(2)
    },
    look(playerId: string, facing: Facing) {
      pcOf(playerId).facing = facing
      game.frame(2)
    },
    /** `playerId` presses the action button where they stand. */
    use(playerId: string) {
      const { lastTileX, lastTileY, facing } = pcOf(playerId)
      game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, {
        playerId,
        tileX: lastTileX ?? 0,
        tileY: lastTileY ?? 0,
        facing,
      })
      game.frame(2)
    },
    /** What `playerId` has over the head. */
    carried: (playerId: string) =>
      game.find(playerId)?.get(CarriesComponent)?.thing.get(PlacementIdComponent)?.id ?? null,
    /** Where a thing stands, `null` while nobody can say. */
    tileOfThing(id: string): number[] | null {
      const at = thing(id)?.get(TileTransformComponent)
      return at ? [at.tileX, at.tileY] : null
    },
    /** The word at the action button of player `number`, `null` for none. */
    word(number = 1): string | null {
      const slot = slotOfPlayer(ACTION_PROMPT_SLOT, number)
      const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(slot)
      if (typeof value !== 'object') return typeof value === 'string' ? value : null
      return 'lines' in value ? value.lines.map(({ text }) => text).join(', ') : null
    },
    /** Whether one is stopped there. */
    isSolid: ([x, y]: Tile) => game.scene().mapResource.getTileMapForPlane('ground')?.getTile(x, y)?.isSolid === true,
    /** Where the save record has it, `null` = where the map does. */
    recorded(id: string): number[] | null {
      const world = SessionState.get(game.scene(), GameSaveStateComponent)?.world
      const left = world?.components[id]?.carriable as { tileX: number; tileY: number } | undefined
      return left ? [left.tileX, left.tileY] : null
    },
  }
}
