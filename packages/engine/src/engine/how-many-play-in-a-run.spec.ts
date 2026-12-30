/** What asks how many play: doors, people, lists and tasks, while somebody comes and goes. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import {
  EntityStatesComponent,
  GameSaveStateComponent,
  PlacementIdComponent,
  SitsOutComponent,
} from '../components/index.ts'
import { AWAY_MS } from '../play-line/run-leader.ts'
import { taskStatuses } from '../services/task-list.ts'
import type { Condition } from '../types/data/Condition.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, later, play, SECOND, seatsOf, THIRD } from './seated-rig.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

const two: Condition = { type: 'players', atLeast: 2 }
const alone: Condition = { ...two, equals: false }

/** A gate that is open as long as `when` holds. */
const gate = (when: Condition, at: Tile, id = 'gate') => ({
  id,
  at,
  components: [{ type: 'collision' }],
  states: [{ id: 'open', when, components: [{ type: 'collision', blocking: false }] }],
})
/** Somebody who is only there when `when` holds. */
const guard = (when: Condition, at: Tile, id = 'guard') => ({
  id,
  at,
  components: [{ type: 'collision' }, { type: 'presence', when }],
})

type Game = Awaited<ReturnType<typeof play>>
type Played = Pick<Game, 'scene'>
const thing = (game: Played, id: string) =>
  game.scene().world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === id)
const isOpen = (game: Played, id = 'gate') => thing(game, id)?.get(EntityStatesComponent)?.activeStateId === 'open'
const isThere = (game: Played, id = 'guard') => thing(game, id) !== undefined
const flags = (game: Game) => game.engine.getRuntimeSnapshot()?.flags

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('what asks how many play', async () => {
    await it('holds from the first moment of a run, and follows who comes and goes', async () => {
      const things = [gate(two, [2, 2]), guard(alone, [9, 9]), gate({ ...two, atLeast: 3 }, [2, 9], 'three')]
      const game = await play([SECOND], { things })
      expect([isOpen(game), isThere(game), isOpen(game, 'three')]).toStrictEqual([true, false, false])
      game.sit(SECOND, THIRD)
      game.frame()
      expect([isOpen(game), isThere(game), isOpen(game, 'three')]).toStrictEqual([true, false, true])
      game.sit()
      game.frame()
      expect([isOpen(game), isThere(game), isOpen(game, 'three')]).toStrictEqual([false, true, false])
      game.sit(SECOND)
      game.frame()
      expect([isOpen(game), isThere(game)]).toStrictEqual([true, false])
    })

    await it('is right before the first frame, in a new run and behind a door', async () => {
      const things = [guard(alone, [9, 9]), guard(two, [2, 9], 'friend'), door('out', [7, 5])]
      const game = await play([SECOND], { things })
      await game.engine.restart()
      expect([isThere(game), isThere(game, 'friend')]).toStrictEqual([false, true])
      // As "Play as two" does it: they sit down while the map is still the editor's.
      game.engine.setRuntimeMode(false)
      game.engine.setSeats(seatsOf(SECOND))
      game.engine.setRuntimeMode(true)
      expect([isThere(game), isThere(game, 'friend')]).toStrictEqual([false, true])
      game.frame(2)
      // The same two on the other side, looked at before the clock goes on there.
      const [here, there] = [game.maps.room, game.maps.cave]
      there.objectPlacements = here.objectPlacements?.filter(({ id }) => id === 'guard' || id === 'friend')
      game.walk(ME, [1, 0], 30)
      await game.engine.whenSettled()
      await later()
      expect(game.engine.currentMapId).toBe('cave')
      expect([isThere(game), isThere(game, 'friend')]).toStrictEqual([false, true])
    })

    await it('shuts no gate on whoever stands in it when somebody stops playing', async () => {
      const game = await play([SECOND], { things: [gate(two, [5, 3])], start: [5, 5] })
      game.walk(ME, [0, -1], 20)
      expect(game.places()[0]).toStrictEqual([5, 3])
      game.sit()
      game.frame(30)
      expect([isOpen(game), game.places()[0]]).toStrictEqual([true, [5, 3]])
      // They can go on, and once they are out it is shut behind them.
      game.walk(ME, [0, -1], 12)
      game.frame(2)
      expect([isOpen(game), game.places()[0][1] < 3]).toStrictEqual([false, true])
      game.walk(ME, [0, 1], 40)
      expect(game.places()[0]).toStrictEqual([5, 2])
    })

    await it('shuts no gate on whoever stands in it when somebody comes', async () => {
      const game = await play([], { things: [gate(alone, [5, 3])], start: [5, 5] })
      game.walk(ME, [0, -1], 20)
      expect(game.places()[0]).toStrictEqual([5, 3])
      game.sit(SECOND)
      game.frame(30)
      expect([isOpen(game), game.places()[0]]).toStrictEqual([true, [5, 3]])
      game.walk(ME, [0, -1], 12)
      game.frame(2)
      expect(isOpen(game)).toBe(false)
    })

    await it('counts who sits out, and whose gamepad is gone', async () => {
      const game = await play([SECOND], { things: [gate(two, [2, 2])], getsUp: false })
      game.hurt(SECOND, 9)
      game.frame(3)
      expect([game.heroOf(SECOND).has(SitsOutComponent), isOpen(game)]).toStrictEqual([true, true])
      const [mine, theirs] = seatsOf(SECOND)
      game.engine.setSeats([mine, { ...theirs, source: { kind: 'gamepad', place: 1, isMissing: true } }])
      game.frame(3)
      expect(isOpen(game)).toBe(true)
    })

    await it('leaves a list that runs on its branch, and asks the next question anew', async () => {
      const set = (id: string) => ({ id, type: 'set-flag', flag: id, value: true })
      const ask = (id: string, inside: unknown[], otherwise: unknown[]) => ({
        id: `if-${id}`,
        type: 'if',
        condition: two,
        // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
        then: inside,
        otherwise,
      })
      const actions = [
        ask('first', [{ id: 'w', type: 'wait', ms: 1000 }, set('went-on')], [set('was-alone')]),
        ask('then', [set('still-two')], [set('one-left')]),
      ]
      const things = [
        {
          id: 'list',
          at: [7, 5] as const,
          components: [
            { type: 'trigger', on: 'walk-onto' },
            { type: 'actions', actions },
          ],
        },
      ]
      const game = await play([SECOND], { things })
      game.walk(ME, [1, 0], 30)
      game.sit()
      game.frame(120)
      const { 'went-on': wentOn, 'was-alone': wasAlone, 'still-two': stillTwo, 'one-left': oneLeft } = flags(game) ?? {}
      expect([wentOn, wasAlone, stillTwo, oneLeft]).toStrictEqual([true, undefined, undefined, true])
    })

    await it('has a task done once and for all', async () => {
      const tasks = [{ id: 'together', title: 'Play together', doneWhen: two }]
      const game = await play([], { tasks })
      const status = () => taskStatuses(tasks, SessionState.get(game.scene(), GameSaveStateComponent)).get('together')
      expect(status()).toBe('open')
      game.sit(SECOND)
      game.frame(2)
      game.sit()
      game.frame(2)
      expect(status()).toBe('done')
    })

    await it('is not in a save: who goes on alone is alone', async () => {
      const game = await play([SECOND], { things: [gate(two, [2, 2])] })
      const file = await game.save()
      expect(JSON.stringify(file)).not.toMatch(/"playing"/)
      game.sit()
      await game.load(file)
      game.frame(2)
      expect(isOpen(game)).toBe(false)
      game.sit(SECOND)
      await game.load(file)
      expect(isOpen(game)).toBe(true)
    })
  })

  await describe('how many play, at another device', async () => {
    await it('is what it is where the run is led, whoever comes or is away', async () => {
      const things = [gate(two, [2, 2]), guard(alone, [9, 9]), gate({ ...two, atLeast: 3 }, [2, 9], 'three')]
      const rig = await playTwo({ things })
      const { leader, guest } = rig
      const at = ({ game }: typeof leader) => [isOpen(game), isThere(game), isOpen(game, 'three')]
      expect([at(leader), at(guest)]).toStrictEqual([
        [true, false, false],
        [true, false, false],
      ])
      const { engine } = leader.game
      engine.setSeats([...engine.seats, { playerId: THIRD, source: { kind: 'gamepad', place: 1 } }])
      await rig.pass()
      expect([at(leader), at(guest)]).toStrictEqual([
        [true, false, true],
        [true, false, true],
      ])
      engine.setSeats(engine.seats.filter(({ playerId }) => playerId !== THIRD))
      await rig.pass()
      expect(at(guest)).toStrictEqual([true, false, false])
      // Nothing comes from them any more: their hero is off the map, and whoever is left plays alone.
      rig.line.cut(true)
      await rig.pass(AWAY_MS + 1000)
      expect([rig.hero(leader, GUEST), ...at(leader)]).toStrictEqual([null, false, true, false])
      rig.line.cut(false)
      await rig.pass(1000)
      expect([at(leader), at(guest)]).toStrictEqual([
        [true, false, false],
        [true, false, false],
      ])
    })
  })
}
