/** A field with things that can be carried away, for the specs about it. */

import { type Actor, Buttons, Keys } from 'excalibur'
import {
  GameSaveStateComponent,
  HudStateComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { slotOfPlayer } from '../game-systems/hud-slot-spec.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { isReadAndLifted } from '../services/action-word.ts'
import { bodyOf } from '../services/body-name.ts'
import { carriedBy } from '../services/carrying.ts'
import { heroOf } from '../services/heroes.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { play } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { type Field, ME, type Tile } from './two-heroes-rig.ts'

type Placed = NonNullable<Field['things']>[number]

export const stone = (id: string, at: Tile, ...more: readonly unknown[]) => ({
  id,
  at,
  components: [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'carriable' }, ...more],
})

/** One that breaks when it is thrown, with an apple in it. */
export const pot = (id: string, at: Tile, ...more: readonly unknown[]) => ({
  id,
  at,
  components: [
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'carriable', breaks: true, dropItemId: 'apple' },
    ...more,
  ],
})

/** One that is read, lifted with the other button, and leaves a hole. */
export const note = (id: string, at: Tile) => ({
  id,
  at,
  components: [
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'dialogue', lines: ['Mind the geese'] },
    { type: 'carriable', leaves: 'hole' },
  ],
})

/** It says something, and cannot be lifted. */
export const sign = (at: Tile, id = 'sign') => ({
  id,
  at,
  components: [
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions: [say('hello')] },
  ],
})

/** All tiles around these, so that nobody gets out. */
export const wallsAround = (...open: readonly Tile[]): Tile[] => {
  const isOpen = (x: number, y: number) => open.some(([ox, oy]) => ox === x && oy === y)
  const found = open.flatMap(([x, y]) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy): Tile => [x + dx, y + dy])))
  return found.filter(([x, y]) => !isOpen(x, y))
}

/** What a device shows of the things that can be carried, whether it leads or not. */
export function thingsOf(scene: MapScene) {
  const thing = (placementId: string): Actor | null => bodyOf(scene, { placementId })
  return {
    thing,
    /** What `playerId` has over the head. */
    carried: (playerId: string): string | null =>
      carriedBy(heroOf(scene, playerId))?.get(PlacementIdComponent)?.id ?? null,
    /** Where a thing stands, `null` while nobody can say. */
    tileOfThing(id: string): number[] | null {
      const at = thing(id)?.get(TileTransformComponent)
      return at ? [at.tileX, at.tileY] : null
    },
    /** The word at the action button of player `number`, `null` for none. */
    word(number = 1): string | null {
      const slot = slotOfPlayer(ACTION_PROMPT_SLOT, number)
      const value = SessionState.get(scene, HudStateComponent)?.values.get(slot)
      if (typeof value !== 'object') return typeof value === 'string' ? value : null
      return 'lines' in value ? value.lines.map(({ text }) => text).join(', ') : null
    },
    /** Whether one is stopped there. */
    isSolid: ([x, y]: Tile) => scene.mapResource.getTileMapForPlane('ground')?.getTile(x, y)?.isSolid === true,
  }
}

export async function carryField(others: string[] = [], ground: Partial<Field> = {}) {
  const game = await play(others, { ...ground, canCarry: true })
  // Asked anew each time: a door and a load bring another scene.
  const now = () => thingsOf(game.scene())
  const pcOf = (playerId: string) => game.heroOf(playerId).get(PlayerActorComponent)
  return {
    ...game,
    thing: (id: string) => now().thing(id),
    carried: (playerId: string) => now().carried(playerId),
    tileOfThing: (id: string) => now().tileOfThing(id),
    word: (number = 1) => now().word(number),
    isSolid: (tile: Tile) => now().isSolid(tile),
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
    /** `playerId` presses the other button, which puts it down gently, or lifts what can be read. */
    putDown(playerId: string) {
      if (playerId === ME) game.holdKeys([Keys.X])
      else game.press(playerId, [Buttons.Face3])
      game.frame(2)
      if (playerId === ME) game.holdKeys([])
      else game.press(playerId, [])
      game.frame(2)
    },
    /** Player 1 lifts that thing, and stands on `to` with it. */
    fetch(id: string, to: Tile, facing: Facing) {
      const thing = now().thing(id)
      const [x, y] = now().tileOfThing(id) ?? []
      this.stand(ME, [x, y + 1], 'up')
      if (thing && isReadAndLifted(thing)) this.putDown(ME)
      else this.use(ME)
      if (now().carried(ME) !== id) throw new Error(`Nobody has ${id} over the head`)
      this.stand(ME, to, facing)
    },
    /** Where the save record has it, `null` = where the map does. */
    recorded(id: string): number[] | null {
      const world = SessionState.get(game.scene(), GameSaveStateComponent)?.world
      const left = world?.components[id]?.carriable as { tileX: number; tileY: number } | undefined
      return left ? [left.tileX, left.tileY] : null
    },
  }
}

interface Hands extends Partial<Field> {
  readonly make?: (id: string, at: Tile) => Placed
  readonly others?: string[]
}

/** Player 1 at `from` has the thing `thing` over the head, and all is noted that falls into water. */
export async function withThing(
  from: Tile,
  facing: Facing,
  { make = stone, others = [], things = [], ...ground }: Hands = {},
) {
  const game = await carryField(others, { start: [1, 9], ...ground, things: [make('thing', [2, 2]), ...things] })
  const fell: EngineEventMap[typeof EngineEvent.THING_SPLASHED][] = []
  game.engine.events.on(EngineEvent.THING_SPLASHED, (event) => void fell.push(event))
  game.fetch('thing', from, facing)
  return { ...game, fell, fellOn: () => fell.map(({ tileX, tileY }) => `${tileX},${tileY}`) }
}
