/** Two at one device and somebody who does what a list says, played by the hands of both. */

import type { Buttons, Keys, Scene } from 'excalibur'
import {
  AskStateComponent,
  ControlLockComponent,
  DialogueStateComponent,
  HudStateComponent,
  TurnComponent,
} from '../components/index.ts'
import { seatPlayers } from '../services/seats.ts'
import { turnNumber } from '../services/whose-turn.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { GOLD_SLOT } from '../systems/economy.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { GameProjectData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import type { SeatSource } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { worked } from './play-along-rig.ts'
import { field } from './two-heroes-rig.ts'

export const ME = 'local'
export const TWO = 'player-2'
export const WHOLE: SeatSource = { kind: 'keyboard', part: 'whole' }
export const LEFT: SeatSource = { kind: 'keyboard', part: 'left' }
export const RIGHT: SeatSource = { kind: 'keyboard', part: 'right' }
export const pad = (place: number): SeatSource => ({ kind: 'gamepad', place })

/** What stands in a HUD slot of words. */
export function lineIn(scene: Scene, slot: string): string | null {
  const value = SessionState.get(scene, HudStateComponent)?.values.get(slot)
  return value && typeof value === 'object' && 'text' in value ? value.text : null
}

export const say = (text: string): ActionData => ({ id: text, type: 'show-text', text })
/** Two with these devices beside somebody who does `actions`. */
export async function talk(
  actions: readonly ActionData[],
  sources: readonly SeatSource[] = [WHOLE, pad(0)],
  on: 'action-button' | 'auto' = 'action-button',
  more: readonly unknown[] = [],
  phone = false,
  prepare: (data: GameProjectData) => void = () => {},
) {
  const things = [
    { id: 'olaf', at: [8, 5] as const, components: [{ type: 'trigger', on }, { type: 'actions', actions }, ...more] },
  ]
  const ground = await field({ start: [5, 5], things })
  const { data } = ground
  data.items = [...(data.items ?? []), { id: 'pear', name: 'Pear', kind: 'thing' }]
  applyGameSystemsSet(data, { ...data.gameSystems, economy: { enabled: true }, inventory: { enabled: true } })
  prepare(data)
  const game = await worked(ground, 'room', 4, phone)
  const seat = (now: readonly SeatSource[]) => {
    const { engine } = game.scene()
    seatPlayers(
      engine,
      now.map((source, i) => ({ playerId: [ME, TWO, 'player-3'][i], source })),
      ME,
    )
    game.frame(2)
  }
  for (const source of sources) if (source.kind === 'gamepad') game.hold(source.place)
  if (sources.length > 1) seat(sources)
  const box = () => SessionState.get(game.scene(), DialogueStateComponent)
  /** What stands there, all of it. */
  const text = () => {
    const open = box()
    if (open) open.revealed = Number.POSITIVE_INFINITY
    return open?.pages[open.page]?.join(' ') ?? null
  }
  return {
    ...game,
    seat,
    box,
    text,
    ask: () => SessionState.get(game.scene(), AskStateComponent),
    turn: () => SessionState.get(game.scene(), TurnComponent)?.playerId,
    number: () => turnNumber(game.scene()),
    gold: () => SessionState.get(game.scene(), HudStateComponent)?.values.get(GOLD_SLOT),
    /** What the line says to somebody who presses in vain. */
    waitsFor: () => box()?.waitsFor ?? null,
    isLocked: () => SessionState.get(game.scene(), ControlLockComponent) !== null,
    /** `playerId` stands beside Olaf and presses. */
    begin(playerId: string) {
      game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX: 7, tileY: 5, facing: 'right' })
      game.frame(2)
      text()
    },
    key(key: Keys) {
      game.keyDown(key)
      game.frame()
      game.held.delete(key)
      game.frame()
      text()
    },
    button(place: number, button: Buttons) {
      game.hold(place, [button])
      game.frame()
      game.hold(place)
      game.frame()
      text()
    },
  }
}
