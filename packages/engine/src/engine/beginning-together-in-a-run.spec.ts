/** A test run that begins for several: with the page that says how to come in, or with those who sat there before. */

import { describe, expect, it } from '@gjsify/unit'
import { PausedComponent, PlayerActorComponent } from '../components/index.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { Seat } from '../utils/seats.ts'
import { company, KEY_OF } from './play-along-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'

/** A list that begins by itself, as in a game that opens with a scene. */
const OPENING = {
  id: 'opening',
  at: [1, 1],
  components: [
    { type: 'trigger', on: 'auto' },
    { type: 'actions', actions: [{ type: 'show-dialogue', text: 'Once upon a time' }] },
  ],
} as const

const HALVES: readonly Seat[] = [
  { playerId: 'local', source: { kind: 'keyboard', part: 'left' } },
  { playerId: 'player-2', source: { kind: 'keyboard', part: 'right' } },
]

/** The game stands still in the editor, and `begin` starts the run as the host's button does. */
async function edited(players: number | undefined, ground: Parameters<typeof company>[1] = {}) {
  const game = await company(players, ground)
  game.engine.setRuntimeMode(false)
  game.frame(2)
  let opened = 0
  game.engine.events.on(EngineEvent.TRIGGER_FIRED, () => opened++)
  const paused = () => SessionState.get(game.scene(), PausedComponent) !== null
  const tiles = () =>
    game
      .heroes()
      .filter((one) => one.isActive)
      .map((one) => one.get(PlayerActorComponent))
      .map((at) => [at?.lastTileX, at?.lastTileY])
  const begin = (seats: readonly Seat[] = []) => {
    game.engine.setRuntimeMode(true, { company: seats })
    game.onThisClock()
    game.look()
  }
  return { ...game, begin, paused, tiles, opened: () => opened }
}

export default async () => {
  await describe('a run that begins for several', async () => {
    if (!DOM_AVAILABLE) return

    await it('asks first who plays along, on the row for two at the keyboard', async () => {
      const game = await edited(2, { things: [OPENING] })
      game.begin()
      game.frame(60)
      expect([game.pageId(), game.paused(), game.opened()]).toStrictEqual(['come-in', true, 0])
      expect(game.rows()).toStrictEqual(['back', 'halves', 'gamepad'])
      const halves = game.page()?.rows[1]
      expect(game.page()?.cursor).toBe(1)
      // The game has a weapon, so the keys to hit with are named as well.
      expect(JSON.stringify(halves?.details)).toContain('R')
      game.press('keys', 'ok')
      expect([game.pageId(), game.paused()]).toStrictEqual([null, false])
      expect(game.seats()).toStrictEqual(['local left', 'player-2 right'])
      game.frame(3)
      expect(game.opened()).toBe(1)
      expect(game.tiles().length).toBe(2)
    })

    await it('does not hear the Enter that pressed the button of the host', async () => {
      const game = await edited(2)
      game.engine.setRuntimeMode(true, { company: [] })
      game.onThisClock()
      // Held down, a key comes again and again.
      for (let i = 0; i < 5; i++) game.press('keys', 'ok')
      expect([game.pageId(), game.seats()]).toStrictEqual(['come-in', []])
      game.look()
      game.press('keys', 'ok')
      expect(game.seats()).toStrictEqual(['local left', 'player-2 right'])
    })

    await it('takes a gamepad as soon as it is used', async () => {
      const game = await edited(2)
      game.begin()
      game.press(0, 'ok')
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local whole', 'player-2 pad 0']])
    })

    await it('offers no keyboard on a phone where none was seen, and says what it takes', async () => {
      const game = await edited(2, { phone: true })
      game.begin()
      expect(game.rows()).toStrictEqual(['back', 'nothing'])
      expect(game.page()?.cursor).toBe(0)
      expect(JSON.stringify(game.page()?.rows[1].label)).toContain('It takes a gamepad or a keyboard')
      game.press(0, 'ok')
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local screen', 'player-2 pad 0']])
    })

    await it('takes a keyboard on a phone as soon as it is used', async () => {
      const game = await edited(2, { phone: true })
      game.begin()
      game.press('keys', 'down')
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local screen', 'player-2 whole']])
    })

    await it('names the gamepad alone where a phone has one, and the keyboard once a key was pressed', async () => {
      const withPad = await edited(2, { phone: true })
      withPad.hold(0)
      withPad.begin()
      expect([withPad.rows(), withPad.page()?.cursor]).toStrictEqual([['back', 'gamepad'], 0])
      const withKeys = await edited(2, { phone: true })
      withKeys.press('keys', 'down')
      withKeys.begin()
      expect([withKeys.rows()[1], withKeys.page()?.cursor]).toStrictEqual(['halves', 1])
    })

    for (const [way, leave] of [
      ['Back', (game) => game.pick('keys', 'back')],
      ['Escape', (game) => game.press('keys', 'back')],
      ['the back gesture of the host', (game) => game.engine.mapEvents?.emit(EngineEvent.MENU_LEAVE_REQUESTED, {})],
    ] as [string, (game: Awaited<ReturnType<typeof edited>>) => void][]) {
      await it(`goes on alone after ${way}, and only then a list begins by itself`, async () => {
        const game = await edited(2, { things: [{ ...OPENING, components: [OPENING.components[0]] }] })
        game.begin()
        game.frame(60)
        expect([game.pageId(), game.opened()]).toStrictEqual(['come-in', 0])
        leave(game)
        game.frame(3)
        expect([game.pageId(), game.paused(), game.seats()]).toStrictEqual([null, false, []])
        expect(game.opened()).toBe(1)
        game.held.add(KEY_OF.down)
        expect(game.went()).toStrictEqual({ local: [0, 1] })
        // It is a run like any other: the second one can still come in.
        game.held.clear()
        game.press('keys', 'pause')
        expect(game.rows().includes('players')).toBe(true)
      })
    }

    await it('puts those of the last one side by side at once', async () => {
      const game = await edited(2, { things: [OPENING] })
      game.engine.setRuntimeMode(true, { company: HALVES })
      game.frame(3)
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local left', 'player-2 right']])
      const [[x, y] = [], [x2, y2] = []] = game.tiles() as number[][]
      expect(Math.abs(x - x2) + Math.abs(y - y2)).toBe(1)
      expect(game.opened()).toBe(1)
    })

    await it('does so as a new game too, and the one after it is for one again', async () => {
      const game = await edited(2)
      expect(await game.engine.restart({ company: HALVES })).toBe(true)
      game.frame(3)
      expect([game.pageId(), game.tiles().length]).toStrictEqual([null, 2])
      // Restart is the same run to the people who test.
      expect(await game.engine.restart()).toBe(true)
      game.frame(3)
      expect([game.pageId(), game.tiles().length]).toStrictEqual([null, 2])
      game.engine.setRuntimeMode(false)
      game.frame(2)
      game.engine.setRuntimeMode(true)
      game.look()
      expect([game.pageId(), game.seats(), game.tiles().length]).toStrictEqual([null, [], 1])
    })

    await it('asks again while a gamepad is missing, and keeps those who are there', async () => {
      const pad: Seat = { playerId: 'player-2', source: { kind: 'gamepad', place: 0, name: 'Red' } }
      const two = await edited(2)
      two.begin([{ playerId: 'local', source: { kind: 'keyboard', part: 'whole' } }, pad])
      expect([two.pageId(), two.seats()]).toStrictEqual(['come-in', []])
      const three = await edited(3)
      three.begin([...HALVES, { ...pad, playerId: 'player-3' }])
      expect([three.pageId(), three.seats()]).toStrictEqual(['come-in', ['local left', 'player-2 right']])
      three.press('keys', 'back')
      expect([three.pageId(), three.tiles().length]).toStrictEqual([null, 2])
    })

    await it('has no more than the game is for now', async () => {
      const game = await edited(3)
      const { data } = game
      const setPlayers = (players: number) => {
        applyGameSystemsSet(data, { ...data.gameSystems, 'game-ui': { enabled: true, config: { players } } })
        game.engine.projectChanged()
      }
      game.hold(0, [], [0, 0], 'Red')
      setPlayers(2)
      game.begin([...HALVES, { playerId: 'player-3', source: { kind: 'gamepad', place: 0, name: 'Red' } }])
      expect([game.pageId(), game.seats()]).toStrictEqual([null, ['local left', 'player-2 right']])
      game.engine.setRuntimeMode(false)
      setPlayers(1)
      game.begin(HALVES)
      expect([game.pageId(), game.seats()]).toStrictEqual([null, []])
    })

    await it('is any other run in a game for one', async () => {
      for (const players of [undefined, 1]) {
        const game = await edited(players, { things: [OPENING] })
        game.begin()
        expect([game.pageId(), game.paused(), game.seats(), game.opened()]).toStrictEqual([null, false, [], 1])
      }
    })
  })
}
