/** Two people at one device, each with a source of their own. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Buttons, Keys } from 'excalibur'
import { watchGamepads } from '../services/gamepads.ts'
import { keyboardInUse, playingHand } from '../services/keyboard-seen.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { EngineEvent } from '../types/index.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import type { SeatSource } from '../utils/seats.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { ANA, ME, twoHeroes } from './two-heroes-rig.ts'

const LEFT: SeatSource = { kind: 'keyboard', part: 'left' }
const RIGHT: SeatSource = { kind: 'keyboard', part: 'right' }
const EAST: [number, number] = [1, 0]
const SOUTH: [number, number] = [0, 1]

/** Me at 2/2 and Ana at 8/8, with nothing in their way. */
async function seated(mine: SeatSource, hers: SeatSource, makes: (string | null)[] = []) {
  const game = await twoHeroes({ anaFirst: true })
  const engine = game.scene().engine
  const held = new Set<Keys>()
  Object.assign(engine.input, {
    keyboard: { isHeld: (key: Keys) => held.has(key), wasPressed: () => false, getKeys: () => [...held] },
  })
  const pads = makes.map((id) => (id === null ? null : standInPad([], [0, 0], { id })))
  watchGamepads(engine, () => pads)
  game.engine.setSeats([
    { playerId: ME, source: mine },
    { playerId: ANA, source: hers },
  ])
  const asked: number[] = []
  game.engine.events.on(EngineEvent.FREE_GAMEPAD_PRESSED, ({ place }) => void asked.push(place))
  /** How far each goes in so many frames, right and down, in whole pixels. */
  const went = (frames = 10) => {
    const from = [game.me, game.ana].map(({ pos }) => pos.clone())
    game.frame(frames)
    return [game.me, game.ana].map((hero: Actor, i) => [
      Math.sign(Math.round(hero.pos.x - from[i].x)),
      Math.sign(Math.round(hero.pos.y - from[i].y)),
    ])
  }
  return {
    ...game,
    held,
    asked,
    went,
    excalibur: engine,
    hold(place: number, id: string | null, stick: [number, number] = [0, 0], buttons: Buttons[] = []) {
      pads[place] = id === null ? null : standInPad(buttons, stick, { id })
    },
  }
}

export default async () => {
  await describe('two people at one device', async () => {
    if (!DOM_AVAILABLE) return

    await it('walk at once on one keyboard, each with their half', async () => {
      const game = await seated(LEFT, RIGHT)
      game.held.add(Keys.D).add(Keys.Up)
      expect(game.went()).toStrictEqual([
        [1, 0],
        [0, -1],
      ])
      game.held.delete(Keys.D)
      game.frame()
      expect(game.went()).toStrictEqual([
        [0, 0],
        [0, -1],
      ])
    })

    await it('press each for themselves, also while the other one holds their button', async () => {
      const game = await seated(LEFT, RIGHT)
      const pressed: string[] = []
      game.engine.events.on(EngineEvent.PLAYER_ACTION_PRESSED, ({ playerId }) => void pressed.push(playerId))
      game.held.add(Keys.Enter)
      game.frame(3)
      game.held.add(Keys.F)
      game.frame(3)
      // The space bar is nobody's.
      game.held.add(Keys.Space)
      game.frame(3)
      expect(pressed).toStrictEqual([ANA, ME])
    })

    await it('walk at once with keys and a gamepad, and neither moves the other', async () => {
      const game = await seated({ kind: 'keyboard', part: 'whole' }, { kind: 'gamepad', place: 1 }, [null, 'A'])
      game.held.add(Keys.Down)
      game.hold(1, 'A', EAST)
      expect(game.went()).toStrictEqual([
        [0, 1],
        [1, 0],
      ])
      game.hold(1, 'A')
      game.frame()
      expect(game.went()).toStrictEqual([
        [0, 1],
        [0, 0],
      ])
      // My words are not about the pad she used last.
      expect([playingHand(game.excalibur), keyboardInUse(game.excalibur)]).toStrictEqual(['keys', true])
    })

    await it('go on alone when a gamepad is pulled out in the middle of a step, until it is back', async () => {
      const game = await seated({ kind: 'gamepad', place: 0 }, { kind: 'gamepad', place: 1 }, ['A', 'B'])
      game.hold(0, 'A', SOUTH)
      game.hold(1, 'B', EAST)
      game.frame(5)
      game.hold(1, null)
      game.frame()
      expect(game.went()).toStrictEqual([
        [0, 1],
        [0, 0],
      ])
      expect(game.engine.seats[1].source).toStrictEqual({ kind: 'gamepad', place: 1, name: 'B', isMissing: true })
      // Back at another place.
      game.hold(2, 'B', EAST)
      expect(game.went()).toStrictEqual([
        [0, 1],
        [1, 0],
      ])
    })

    await it('keep their own of two equal gamepads', async () => {
      const game = await seated({ kind: 'gamepad', place: 0 }, { kind: 'gamepad', place: 1 }, ['A', 'A', 'A'])
      game.frame()
      for (const place of [0, 1]) {
        game.hold(place, null)
        game.frame(2)
        // The third one lay there all the time.
        game.hold(2, 'A', EAST)
        expect(game.went()).toStrictEqual([
          [0, 0],
          [0, 0],
        ])
        game.hold(2, 'A')
        game.hold(place, 'A', SOUTH)
        const mine = place === 0
        expect(game.went()).toStrictEqual([
          [0, mine ? 1 : 0],
          [0, mine ? 0 : 1],
        ])
        game.hold(place, 'A')
      }
    })

    await it('hear a free gamepad that wants to play, once for a press', async () => {
      const game = await seated(LEFT, RIGHT, ['A'])
      game.frame()
      game.hold(0, 'A', EAST, [Buttons.Face1])
      expect(game.went(5)).toStrictEqual([
        [0, 0],
        [0, 0],
      ])
      expect(game.asked).toStrictEqual([0])
      game.hold(0, 'A')
      game.frame()
      game.hold(0, 'A', [0, 0], [Buttons.Face1])
      game.frame(3)
      expect(game.asked).toStrictEqual([0, 0])
    })

    await it('are muted one by one after a pause', async () => {
      const game = await seated({ kind: 'gamepad', place: 0 }, { kind: 'gamepad', place: 1 }, ['A', 'A'])
      game.frame()
      const { events } = game.engine
      let swings = 0
      events.on(EngineEvent.ATTACK_SWUNG, () => void swings++)
      // Hers begins the pause and ends it, with her hit held; mine is free all the time.
      const press = (buttons: Buttons[]) => {
        game.hold(1, 'A', [0, 0], buttons)
        game.frame(2)
      }
      press([Buttons.Start])
      expect(isRunPaused(game.scene())).toBe(true)
      press([Buttons.Face3])
      press([Buttons.Face3, Buttons.Start])
      expect(isRunPaused(game.scene())).toBe(false)
      game.frame(10)
      expect(swings).toBe(0)
      game.hold(0, 'A', [0, 0], [Buttons.Face3])
      game.frame(3)
      expect(swings).toBe(1)
    })
  })
}
