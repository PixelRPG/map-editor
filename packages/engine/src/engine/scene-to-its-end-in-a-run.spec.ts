/**
 * While one hero is in a scene another one still finishes a step: onto a door, a
 * plate, the start of another scene. Nobody's list is cut short by that, and
 * nobody's step is lost. Played with the keyboard and a gamepad for each of the others.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Buttons } from 'excalibur'
import {
  ControlLockComponent,
  DialogueStateComponent,
  GameOverStateComponent,
  PlacementIdComponent,
} from '../components/index.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { whoseTurn } from '../services/whose-turn.ts'
import type { TriggerComponent } from '../components/trigger.component.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { Facing } from '../types/data/Facing.ts'
import { wentOffOn } from '../services/went-off.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { company, KEY_OF } from './play-along-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, FOURTH, keysOf, plate, SECOND, seatsOf, THIRD } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { type Field, ME, type Tile, tileOf } from './two-heroes-rig.ts'

const PLAYERS = [ME, SECOND, THIRD, FOURTH]
/** From one tile to the next a hero takes ten frames. */
const A_TILE = 10
/** From the middle of a tile onto the next, with the frame in which that is said. */
const OVER_THE_EDGE = 7

const flag = (name: string): ActionData => ({ id: name, type: 'set-flag', flag: name, value: true })
const gold = (amount: number): ActionData => ({ id: 'gold', type: 'change-gold', amount })
const led = (who: 'player' | string, ...way: (readonly [Facing, number])[]): ActionData => ({
  id: `led-${who}`,
  type: 'move-route',
  ...(who === 'player' ? { target: 'player' } : { target: 'placement', targetPlacementId: who }),
  steps: way.map(([dir, tiles]) => ({ kind: 'walk', dir, tiles })),
  throughWalls: true,
})
const thing = (id: string, at: Tile, on: TriggerComponent['on'], actions: ActionData[], more: object = {}) => ({
  id,
  at,
  components: [
    { type: 'trigger', on, ...more },
    { type: 'actions', actions },
  ],
})
const ONCE = { once: true }
/** Somebody solid, whom a scene can lead. */
const granny = (at: Tile) => ({
  id: 'granny',
  at,
  components: [{ type: 'collision' }, { type: 'movement', tilesPerSec: 6 }],
})

/** `count` play where these things are: me at (5, 5), the others at (6, 5), (4, 5) and (5, 4). */
async function several(things: readonly unknown[], count = 2, ground: Partial<Field> = {}) {
  const game = await company(4, { ...ground, things: things.flat() as Field['things'] })
  for (let place = 1; place < count; place++) game.hold(place)
  game.engine.setSeats(seatsOf(...PLAYERS.slice(1, count)))
  game.frame(2)
  const text = () => SessionState.get(game.scene(), DialogueStateComponent)
  const heroOf = (playerId: string) => game.find(playerId) as Actor
  const isInScene = () => SessionState.get(game.scene(), ControlLockComponent) !== null
  /** A frame, in which whoever has the turn presses their button if there is something to read. */
  const readOn = () => {
    const box = text()
    const place = PLAYERS.indexOf(whoseTurn(game.scene()) ?? ME)
    if (box) box.revealed = Number.POSITIVE_INFINITY
    if (box && place > 0) game.hold(place, [Buttons.Face1])
    if (box && place <= 0) game.keyDown(KEY_OF.ok)
    game.frame()
    if (place > 0) game.hold(place)
    game.held.delete(KEY_OF.ok)
    return box ? (box.pages[box.page]?.join(' ') ?? '') : null
  }
  return {
    ...game,
    at: (playerId: string) => tileOf(heroOf(playerId)),
    mapId: () => game.scene().mapResource.mapData.id,
    flags: () => game.engine.getRuntimeSnapshot()?.flags ?? {},
    goldOf: (playerId: string) => game.engine.getRuntimeSnapshot()?.players[playerId]?.gold,
    press: (playerId: string, facing: Facing) => {
      const [tileX, tileY] = tileOf(heroOf(playerId))
      game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX, tileY, facing })
    },
    /** These walk that way with their sticks for so many frames. */
    walk(who: readonly string[], [x, y]: [number, number], frames: number) {
      for (const playerId of who) {
        if (playerId === ME) for (const key of keysOf([x, y])) game.held.add(key)
        else game.hold(PLAYERS.indexOf(playerId), [], [x, y])
      }
      game.frame(frames)
      for (const playerId of who) {
        if (playerId === ME) game.held.clear()
        else game.hold(PLAYERS.indexOf(playerId))
      }
    },
    /** Stands there already, and all that goes with a step has happened. */
    step: (playerId: string, [tileX, tileY]: Tile) =>
      game.engine.mapEvents?.emit(EngineEvent.PLAYER_TILE_CHANGED, { playerId, tileX, tileY, previous: null }),
    put(playerId: string, [tileX, tileY]: Tile) {
      const { mapResource } = game.scene()
      arriveAt({ scene: game.scene(), mapResource, events: game.scene().mapEvents }, heroOf(playerId), { tileX, tileY })
    },
    /** Where the one stands whom a scene can lead. */
    granny: () => tileOf(game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'granny') as Actor),
    text,
    isInScene,
    readOn,
    /** Everything that is said until everybody can walk again. */
    read() {
      const seen: string[] = []
      for (let i = 0; i < 200 && (text() || isInScene()); i++) {
        const now = readOn()
        if (now !== null && seen.at(-1) !== now) seen.push(now)
        game.frame(2)
      }
      return seen
    },
  }
}

export default async () => {
  await describe('a hero who steps somewhere as a scene of another begins', async () => {
    if (!DOM_AVAILABLE) return

    await it('has pressed a plate, whatever the frame the talk began in', async () => {
      const wrong: number[] = []
      for (let frames = 1; frames <= 2 * A_TILE; frames++) {
        const game = await several([plate([8, 5]), thing('olaf', [4, 5], 'action-button', [say('Hello!')])])
        game.walk([SECOND], [1, 0], frames)
        game.press(ME, 'left')
        game.frame(2)
        game.read()
        game.frame(2)
        const isOn = game.at(SECOND)[0] === 8
        if (isOn !== (game.flags()['plate-down'] === true)) wrong.push(frames)
      }
      expect(wrong).toStrictEqual([])
    })

    await it('has let go of a plate too, if nobody else is on it', async () => {
      const left = []
      for (const other of [ME, THIRD]) {
        const game = await several([plate([6, 5]), thing('olaf', [5, 6], 'walk-onto', [say('Hello!')])], 3)
        game.put(SECOND, [6, 5])
        game.step(SECOND, [6, 5])
        expect(game.flags()['plate-down']).toBe(true)
        // Me into the talk, and the second off the plate, in one frame.
        game.walk([ME, SECOND], [0, 1], OVER_THE_EDGE)
        if (other === THIRD) game.put(THIRD, [6, 5])
        expect(game.read()).toStrictEqual(['Hello!'])
        game.frame(2)
        left.push(game.flags()['plate-down'])
      }
      expect(left).toStrictEqual([false, true])
    })

    await it('begins a scene of their own after it, each once, and each gives', async () => {
      const told = (name: string, at: Tile) => thing(name, at, 'walk-onto', [say(name), gold(1), flag(name)], ONCE)
      const game = await several([told('one', [5, 6]), told('two', [6, 6]), told('three', [4, 6])], 3)
      game.walk([ME, SECOND, THIRD], [0, 1], A_TILE)
      expect(game.read().sort()).toStrictEqual(['one', 'three', 'two'])
      expect([ME, SECOND, THIRD].map(game.goldOf)).toStrictEqual([1, 1, 1])
      game.walk([ME, SECOND, THIRD], [0, 1], A_TILE)
      game.walk([ME, SECOND, THIRD], [0, -1], A_TILE)
      expect(game.read()).toStrictEqual([])
    })

    await it('is not heard with a press, but has not used it up either', async () => {
      const chest = thing('chest', [7, 5], 'action-button', [say('A coin!'), gold(1)], ONCE)
      const game = await several([thing('olaf', [4, 5], 'action-button', [say('Hello!')]), chest])
      game.press(ME, 'left')
      game.press(SECOND, 'right')
      expect(game.read()).toStrictEqual(['Hello!'])
      expect(game.goldOf(SECOND)).toBe(0)
      game.press(SECOND, 'right')
      expect(game.read()).toStrictEqual(['A coin!'])
      expect(game.goldOf(SECOND)).toBe(1)
    })
  })

  await describe('a scene that is skipped and leads the hero onto a plate with a list of its own', async () => {
    if (!DOM_AVAILABLE) return
    const things = [
      granny([2, 9]),
      thing('olaf', [4, 5], 'action-button', [
        say('Come along!'),
        led('player', ['right', 3]),
        say('Here we are.'),
        led('granny', ['up', 1]),
      ]),
      thing('plate', [8, 5], 'walk-onto', [say('Click!'), led('granny', ['up', 2]), say('It opens.'), flag('open')]),
    ]
    const TOO_LONG = 200
    /** The scene until it is over, or until this frame of it. */
    const played = async (until = TOO_LONG) => {
      const game = await several(things, 1)
      game.press(ME, 'left')
      let frames = 0
      // A button has to be let go before it closes the next box.
      for (; frames < until && game.isInScene(); frames++) {
        if (frames % 3 === 0) game.readOn()
        else game.frame()
      }
      return { game, frames }
    }

    await it('is over before that list begins, which is told whole and keeps the hero until its end', async () => {
      const { frames } = await played()
      // To the plate and granny's one step.
      expect(frames).toBeGreaterThan(4 * A_TILE)
      expect(frames).toBeLessThan(TOO_LONG)
      const wrong: unknown[] = []
      for (let at = 0; at < frames; at += 4) {
        const { game } = await played(at)
        game.engine.mapEvents?.emit(EngineEvent.SKIP_REQUESTED, {})
        // Somebody in a hurry, who wants on from the first frame.
        game.held.add(KEY_OF.down)
        for (let i = 0; i < 20 && !game.text(); i++) game.frame()
        const said = game.read()
        const end = [said, game.at(ME), game.granny(), game.flags().open]
        game.held.clear()
        const meant = [['Click!', 'It opens.'], [8, 5], [2, 6], true]
        if (JSON.stringify(end) !== JSON.stringify(meant)) wrong.push([at, ...end])
      }
      expect(wrong).toStrictEqual([])
    })
  })

  await describe('a door in the middle of a scene', async () => {
    if (!DOM_AVAILABLE) return
    const scene = (...before: ActionData[]) => thing('olaf', [5, 6], 'walk-onto', [...before, say('Hello!'), gold(1)])

    await it('opens after it for whoever stepped into it', async () => {
      const game = await several([door('door', [6, 6]), scene()])
      game.walk([ME, SECOND], [0, 1], A_TILE)
      expect(game.mapId()).toBe('room')
      expect(game.read()).toStrictEqual(['Hello!'])
      game.frame(2)
      await game.arrived()
      expect([game.mapId(), game.goldOf(ME)]).toStrictEqual(['cave', 1])
    })

    await it('opens after it for whom the scene led there, but not for whom it led past', async () => {
      const ends = []
      for (const way of [
        [['right', 3]],
        [
          ['right', 3],
          ['down', 1],
        ],
      ] as const) {
        const game = await several([door('door', [8, 6]), scene(led('player', ...way))])
        game.walk([ME], [0, 1], A_TILE)
        game.frame(60)
        expect(game.read()).toStrictEqual(['Hello!'])
        game.frame(2)
        await game.arrived()
        ends.push([game.mapId(), game.goldOf(ME)])
      }
      expect(ends).toStrictEqual([
        ['cave', 1],
        ['room', 1],
      ])
    })

    await it('stays shut for whom somebody only pushed onto it, until they step on it', async () => {
      // No free tile to step aside to: walls, and doors below and behind.
      const things = [door('door', [6, 6]), door('other', [7, 5]), granny([9, 5]), scene(led('granny', ['left', 4]))]
      const walls: Tile[] = [
        [6, 4],
        [5, 4],
        [4, 5],
      ]
      const game = await several(things, 2, { walls })
      game.walk([ME], [0, 1], A_TILE)
      game.frame(60)
      // She went through where the second stood.
      expect(game.at(SECOND)).toStrictEqual([6, 6])
      expect(game.read()).toStrictEqual(['Hello!'])
      game.frame(5)
      await game.arrived()
      expect([game.mapId(), game.goldOf(ME)]).toStrictEqual(['room', 1])
      game.walk([SECOND], [0, 1], A_TILE)
      game.walk([SECOND], [0, -1], A_TILE)
      await game.arrived()
      expect(game.mapId()).toBe('cave')
    })

    await it('forgets who waited when it is the end of the scene, and what they stepped on is not used up', async () => {
      const out: ActionData = { id: 'out', type: 'teleport', targetMapId: 'cave', targetTileX: 6, targetTileY: 6 }
      const gift = thing('gift', [6, 6], 'walk-onto', [say('A coin!'), gold(1)], ONCE)
      const game = await several([thing('olaf', [5, 6], 'walk-onto', [say('Come!'), out]), gift])
      game.walk([ME, SECOND], [0, 1], A_TILE)
      expect(game.read()).toStrictEqual(['Come!'])
      await game.arrived()
      expect([game.mapId(), game.read(), game.goldOf(SECOND)]).toStrictEqual(['cave', [], 0])
      expect(wentOffOn(game.scene(), 'room')).toStrictEqual([])
    })

    await it('lets a plate come up that somebody left as the scene began', async () => {
      const out: ActionData = { id: 'out', type: 'teleport', targetMapId: 'cave', targetTileX: 6, targetTileY: 6 }
      const game = await several([plate([6, 5]), thing('olaf', [5, 6], 'walk-onto', [say('Come!'), out])])
      game.put(SECOND, [6, 5])
      game.step(SECOND, [6, 5])
      game.walk([ME, SECOND], [0, 1], OVER_THE_EDGE)
      expect(game.read()).toStrictEqual(['Come!'])
      await game.arrived()
      expect([game.mapId(), game.flags()['plate-down']]).toStrictEqual(['cave', false])
    })
  })

  await describe('once a door was taken', async () => {
    if (!DOM_AVAILABLE) return

    await it('nothing begins on the map that is left, and nothing there is used up', async () => {
      const smith = thing('smith', [4, 5], 'action-button', [gold(5), say('And now your sword'), flag('sword')], ONCE)
      const gift = thing('gift', [5, 6], 'walk-onto', [gold(1)], ONCE)
      const game = await several([door('door', [6, 6]), smith, gift])
      game.walk([SECOND], [0, 1], OVER_THE_EDGE)
      expect(game.at(SECOND)).toStrictEqual([6, 6])
      game.press(ME, 'left')
      game.walk([ME], [0, 1], A_TILE)
      expect(game.mapId()).toBe('room')
      await game.arrived()
      expect([game.mapId(), game.goldOf(ME), game.flags().sword]).toStrictEqual(['cave', 0, undefined])
    })

    await it('all goes on when the other map does not come', async () => {
      const olaf = thing('olaf', [4, 5], 'action-button', [say('Hello!')])
      const game = await several([door('door', [6, 6], 'nowhere'), olaf])
      game.walk([SECOND], [0, 1], A_TILE)
      await game.arrived()
      game.press(ME, 'left')
      expect([game.mapId(), game.read()]).toStrictEqual(['room', ['Hello!']])
    })
  })

  await describe('what waited for a scene', async () => {
    if (!DOM_AVAILABLE) return

    await it('is forgotten when the game ends or begins anew with it', async () => {
      const gift = thing('gift', [6, 6], 'walk-onto', [gold(1), flag('gift')])
      const ended = await several([
        thing('olaf', [5, 6], 'walk-onto', [say('Bye!'), { id: 'end', type: 'end-game' }]),
        gift,
      ])
      ended.walk([ME, SECOND], [0, 1], A_TILE)
      ended.read()
      ended.frame(5)
      expect([SessionState.get(ended.scene(), GameOverStateComponent) !== null, ended.flags().gift]).toStrictEqual([
        true,
        undefined,
      ])

      const anew = await several([
        thing('left', [6, 5], 'walk-off', [flag('left')]),
        thing('olaf', [5, 6], 'walk-onto', [say('Hello!')]),
      ])
      anew.put(SECOND, [6, 5])
      anew.walk([ME, SECOND], [0, 1], A_TILE)
      expect(anew.at(SECOND)).toStrictEqual([6, 6])
      anew.engine.setRuntimeMode(false)
      anew.engine.setRuntimeMode(true)
      anew.frame(5)
      expect(anew.flags().left).toBe(undefined)
    })

    await it('is only for whoever still stands there', async () => {
      const gift = thing('gift', [6, 6], 'walk-onto', [gold(1), flag('gift')])
      const got = []
      for (const isGone of [false, true]) {
        const game = await several([thing('olaf', [5, 6], 'walk-onto', [say('Hello!')]), gift])
        game.walk([ME, SECOND], [0, 1], A_TILE)
        while (game.isInScene()) game.readOn()
        if (isGone) game.put(SECOND, [8, 8])
        game.frame(2)
        got.push(game.flags().gift)
      }
      expect(got).toStrictEqual([true, undefined])
    })

    await it('is forgotten with whoever stops playing', async () => {
      const gift = thing('gift', [6, 6], 'walk-onto', [gold(1), flag('gift')])
      const game = await several([thing('olaf', [5, 6], 'walk-onto', [say('Hello!')]), gift])
      game.walk([ME, SECOND], [0, 1], A_TILE)
      game.engine.setSeats(seatsOf())
      expect(game.read()).toStrictEqual(['Hello!'])
      game.frame(3)
      expect([game.find(SECOND), game.flags().gift]).toStrictEqual([undefined, undefined])
    })

    await it('is not what a scene led somebody over', async () => {
      const passed = thing('passed', [7, 6], 'walk-onto', [say('Passed!')])
      const olaf = thing('olaf', [5, 6], 'walk-onto', [led('player', ['right', 4]), say('Hello!')])
      const game = await several([plate([8, 6]), passed, olaf])
      game.walk([ME], [0, 1], A_TILE)
      game.frame(60)
      expect(game.read()).toStrictEqual(['Hello!'])
      expect([game.at(ME), game.flags()['plate-down']]).toStrictEqual([[9, 6], undefined])
    })
  })
}
