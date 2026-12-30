/** The hearts of each player on the picture, and whose gold is there. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons } from 'excalibur'
import {
  HudStateComponent,
  type HudSlotValue,
  hudValueKey,
  LedBodyComponent,
  LooksOnComponent,
  PlayerNumberComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { heroOf } from '../services/heroes.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import { EngineEvent } from '../types/index.ts'
import type { SeatSource } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { FOURTH, play, SECOND, THIRD } from './seated-rig.ts'
import { ME, pad, talk, TWO, WHOLE } from './talk-rig.ts'

type Game = { scene(): Parameters<typeof SessionState.get>[0] }
const shown = (game: Game): HudSlotValue | undefined =>
  SessionState.get(game.scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
const row = (number: number, filled: number, total = 5) => ({ number, filled, total })
const LINE: SeatSource = { kind: 'line' }
const SHOP = [{ type: 'shop', stock: [] }]

const rich = async (sources: readonly SeatSource[], hasMoney = true) => {
  const game = await talk([], sources, undefined, SHOP, false, (data) => {
    if (!hasMoney) applyGameSystemsSet(data, { ...data.gameSystems, economy: { enabled: false } })
  })
  for (const [amount, playerId] of [
    [3, ME],
    [9, TWO],
  ] as const) {
    game.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount, playerId })
  }
  game.frame()
  return game
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the hearts on the picture', async () => {
    await it('are a row for each while several play, by their numbers', async () => {
      const game = await play([THIRD, SECOND])
      expect(shown(game)).toStrictEqual({ rows: [row(1, 5), row(2, 5), row(3, 5)] })
      game.hurt(SECOND, 2)
      game.hurt(THIRD, 1)
      expect(shown(game)).toStrictEqual({ rows: [row(1, 5), row(2, 3), row(3, 4)] })
      game.engine.mapEvents?.emit(EngineEvent.HEAL_REQUESTED, { amount: 1, playerId: SECOND })
      expect(shown(game)).toStrictEqual({ rows: [row(1, 5), row(2, 4), row(3, 4)] })
    })

    await it('are those of the one who plays alone, before the others and after them', async () => {
      const game = await play([])
      game.hurt(ME, 1)
      expect(shown(game)).toStrictEqual({ filled: 4, total: 5 })
      game.sit(SECOND, FOURTH)
      expect(shown(game)).toStrictEqual({ rows: [row(1, 4), row(2, 5), row(4, 5)] })
      game.sit(FOURTH)
      expect(shown(game)).toStrictEqual({ rows: [row(1, 4), row(4, 5)] })
      game.sit()
      expect(shown(game)).toStrictEqual({ filled: 4, total: 5 })
    })

    await it('are everybody’s on a device that looks on, by the numbers the leader gave', async () => {
      const game = await play([SECOND])
      const [mine, theirs] = [game.heroOf(ME), game.heroOf(SECOND)]
      SessionState.set(game.scene(), new LooksOnComponent(null, ME))
      mine.addComponent(new PlayerNumberComponent(2))
      theirs.addComponent(new PlayerNumberComponent(1))
      const live = theirs.get(StatsRuntimeComponent)
      if (live) live.hp = 2
      game.frame()
      expect(shown(game)).toStrictEqual({ rows: [row(1, 2), row(2, 5)] })
    })
  })

  await describe('the gold on the picture', async () => {
    await it('is there during a sale only while several share the picture, with the number of the buyer', async () => {
      const game = await rich([WHOLE, pad(0)])
      expect(game.gold()).toBe(undefined)
      game.begin(TWO)
      expect([game.text() !== null, game.gold()]).toStrictEqual([true, { count: 9, player: 2 }])
      while (game.text() !== null) game.button(0, Buttons.Face1)
      expect(game.gold()).toBe(undefined)
      game.begin(ME)
      expect(game.gold()).toStrictEqual({ count: 3, player: 1 })
    })

    await it('is mine again when the others stop, and goes when somebody comes', async () => {
      const game = await rich([WHOLE])
      // With what the other one had, for as long as they are away.
      expect(game.gold()).toBe(12)
      game.seat([WHOLE, pad(0)])
      expect(game.gold()).toBe(undefined)
      game.seat([WHOLE])
      expect(game.gold()).toBe(12)
      // At the same place as before, so that nothing in the record changes.
      game.seat([WHOLE, pad(0)])
      expect(game.gold()).toBe(undefined)
      game.seat([WHOLE])
      game.begin(ME)
      expect([game.text() !== null, game.gold()]).toStrictEqual([true, 12])
    })

    await it('is drawn anew for another buyer with as much', async () => {
      const purses = [1, 2].map((player) => hudValueKey({ count: 5, player }))
      expect(purses[0] === purses[1]).toBe(false)
    })

    await it('is mine all the time where the others have a picture of their own', async () => {
      const seated = await rich([WHOLE, LINE])
      expect(seated.gold()).toBe(3)
      const led = await rich([WHOLE, pad(0)])
      const theirs = heroOf(led.scene(), TWO)
      theirs?.addComponent(new LedBodyComponent())
      led.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 4, playerId: ME })
      led.frame()
      expect(led.gold()).toBe(7)
    })

    await it('is a line of each one’s own bag while several play, and only in a game with money', async () => {
      const purse = async (sources: readonly SeatSource[], by: number | 'keys', hasMoney = true) => {
        const game = await rich(sources, hasMoney)
        game.press(by, 'pause')
        game.pick(by, 'bag')
        return game.page()?.rows.find(({ id }) => id === 'purse')
      }
      expect(await purse([WHOLE, pad(0)], 0)).toStrictEqual({
        id: 'purse',
        label: { en: '9 coins', de: '9 Münzen' },
        kind: 'text',
      })
      expect((await purse([WHOLE, pad(0)], 'keys'))?.label).toStrictEqual({ en: '3 coins', de: '3 Münzen' })
      expect(await purse([WHOLE], 'keys')).toBe(undefined)
      expect(await purse([WHOLE, pad(0)], 0, false)).toBe(undefined)
    })
  })
}
