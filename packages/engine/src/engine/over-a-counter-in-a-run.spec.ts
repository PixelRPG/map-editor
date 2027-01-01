/** Somebody behind a counter sells and talks over it: by the button, its word and a tap, here and at another device. */

import { describe, expect, it } from '@gjsify/unit'

import { HudStateComponent } from '../components/index.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { EngineEvent } from '../types/index.ts'
import type { Facing } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { heard } from '../utils/heard.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

type Tile = readonly [number, number]
const TILE = 16

const solid = { type: 'collision' }
const button = { type: 'trigger', on: 'action-button' }
const says = (text: string, speaker?: string) => ({ type: 'dialogue', lines: [text], speaker })
const ann = (...at: Tile) => ({ id: 'ann', at, components: [solid, button, says('Good day', 'Ann')] })
const bowl = (...at: Tile) => ({ id: 'bowl', at, components: [solid, button, says('Empty')] })
const stone = (...at: Tile) => ({ id: 'stone', at, components: [solid, button, { type: 'carriable' }] })

/** Both play on one map. */
async function shop(ground: TwoDevices) {
  const rig = await playTwo({ weather: { delayMs: 30 }, ...ground })
  const { game } = rig.leader
  const said: string[] = []
  game.scene().mapEvents.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(heard(text)))
  for (const side of [rig.leader, rig.guest]) {
    Object.assign(side.game.engine.excalibur.screen, { screenToWorldCoordinates: (at: object) => at })
  }
  const word = (side: typeof rig.leader) =>
    SessionState.get(side.game.scene(), HudStateComponent)?.values.get(ACTION_PROMPT_SLOT) ?? null
  return {
    ...rig,
    said,
    /** The word at the leader and at the guest. */
    words: () => [word(rig.leader), word(rig.guest)],
    async stand(playerId: string, [tileX, tileY]: Tile, facing: Facing) {
      const hero = rig.hero(rig.leader, playerId)
      const scene = game.scene()
      if (hero)
        arriveAt({ scene, mapResource: scene.mapResource, events: scene.mapEvents }, hero, { tileX, tileY, facing })
      await rig.pass(500)
    },
    async press(side: 'leader' | 'guest') {
      rig[side].wish = { actionHeld: true }
      await rig.pass(150)
      rig[side].wish = {}
      await rig.pass(300)
    },
    async tap([x, y]: Tile, ms = 2500) {
      const screenPos = { x: (x + 0.5) * TILE, y: (y + 0.5) * TILE }
      game.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, { screenPos })
      await rig.pass(ms)
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('somebody behind a counter', async () => {
    await it('is talked to by the button, which says so, and not from a step to the side or turned away', async () => {
      const t = await shop({
        things: [ann(8, 5)],
        counters: [
          [7, 4],
          [7, 5],
          [7, 6],
        ],
      })
      for (const [at, facing] of [
        [[6, 4], 'right'],
        [[6, 6], 'right'],
        [[6, 5], 'down'],
      ] as [Tile, Facing][]) {
        await t.stand(ME, at, facing)
        expect([at, t.words()[0]]).toStrictEqual([at, null])
        await t.press('leader')
      }
      expect(t.said).toStrictEqual([])
      await t.stand(ME, [6, 5], 'right')
      expect(t.words()[0]).toBe('Talk')
      await t.press('leader')
      expect(t.said).toStrictEqual(['Good day'])
    })

    await it('is behind two tiles of it, and not behind three or a wall', async () => {
      for (const [counters, walls, word] of [
        [
          [
            [7, 5],
            [8, 5],
          ],
          [],
          'Talk',
        ],
        [
          [
            [6, 5],
            [7, 5],
            [8, 5],
          ],
          [],
          null,
        ],
        [[[7, 5]], [[8, 5]], null],
        [[], [[8, 5]], null],
      ] as [Tile[], Tile[], string | null][]) {
        const t = await shop({ things: [ann(9, 5)], counters, walls })
        await t.stand(ME, [(counters[0] ?? [8])[0] - 1, 5], 'right')
        expect([counters.length, walls.length, t.words()[0]]).toStrictEqual([counters.length, walls.length, word])
      }
    })

    await it('comes after a thing on the counter, and a thing behind it stays out of reach', async () => {
      const counters: Tile[] = [[7, 5]]
      const both = await shop({ things: [ann(8, 5), bowl(7, 5)], counters })
      await both.stand(ME, [6, 5], 'right')
      expect(both.words()[0]).toBe('Read')
      await both.press('leader')
      expect(both.said).toStrictEqual(['Empty'])
      const thing = await shop({ things: [bowl(8, 5)], counters })
      await thing.stand(ME, [6, 5], 'right')
      expect(thing.words()[0]).toBe(null)
    })

    await it('is not talked to by somebody who carries a thing: the button throws it or puts it down', async () => {
      const t = await shop({ things: [ann(8, 5), stone(6, 4)], counters: [[7, 5]], canCarry: true })
      await t.stand(ME, [6, 5], 'up')
      await t.press('leader')
      await t.stand(ME, [6, 5], 'right')
      expect(t.words()[0] === 'Talk').toBe(false)
      await t.press('leader')
      expect(t.said).toStrictEqual([])
    })

    await it('is talked to by one tap, from the near side of the counter', async () => {
      // A row of counter with a gap far away at its end: round it one could stand beside her.
      const counters = Array.from({ length: 7 }, (_, y): Tile => [7, y])
      const t = await shop({ things: [ann(8, 2)], counters })
      await t.tap([8, 2])
      expect([t.tiles(t.leader)[0], t.said]).toStrictEqual([[6, 2], ['Good day']])
    })

    await it('is gone round to where that is nearer', async () => {
      const t = await shop({ things: [ann(8, 5)], counters: [[7, 5]] })
      await t.stand(ME, [8, 7], 'up')
      await t.tap([8, 5])
      expect([t.tiles(t.leader)[0], t.said]).toStrictEqual([[8, 6], ['Good day']])
    })

    await it('is talked to by a guest at another device, who sees the same word', async () => {
      const t = await shop({ things: [ann(8, 5)], counters: [[7, 5]] })
      await t.stand(GUEST, [6, 5], 'right')
      expect(t.words()[1]).toBe('Talk')
      await t.press('guest')
      expect(t.said).toStrictEqual(['Good day'])
    })
  })
}
