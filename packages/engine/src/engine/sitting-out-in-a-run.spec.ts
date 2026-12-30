/** Who has no hearts while others play on: sits out, comes back, and when the game is lost. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Buttons, Keys } from 'excalibur'
import {
  CompanionComponent,
  GameSaveStateComponent,
  HeroRingComponent,
  type HudSlotValue,
  HudStateComponent,
  InvulnerableUntilComponent,
  KnockbackComponent,
  SaveSessionComponent,
  SitsOutComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { groupMembers } from '../services/group-film.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { USE_REFUSED } from '../services/menu-words.ts'
import { pauseRun, resumeRun } from '../services/run-pause.ts'
import { SaveRefusal } from '../services/save-refusal.ts'
import { SITS_OUT_MS } from '../services/sitting-out.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { AUTOSAVE_GAP_MS } from '../systems/moment-save.system.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { JOIN } from './friend-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, later, play, plate, SECOND, THIRD } from './seated-rig.ts'
import { pad, say, talk, WHOLE } from './talk-rig.ts'
import { ME, type Tile, tileOf } from './two-heroes-rig.ts'

const FRAME_MS = 100
const list = (id: string, actions: readonly unknown[], more: Record<string, unknown> = {}) => ({
  id,
  at: [2, 9] as const,
  components: [
    { type: 'trigger', on: 'walk-onto' },
    { type: 'actions', actions, ...more },
  ],
})
const enemy = (id: string, at: Tile, over: Record<string, unknown> = {}) => ({
  id,
  at,
  components: [
    { type: 'movement', tilesPerSec: 3 },
    { type: 'stats', maxHp: 1 },
    { type: 'hurtbox' },
    { type: 'hostile', behaviour: 'chase', aggroTiles: 20, contactDamage: 1, respawn: false, dropChance: 0, ...over },
  ],
})

type Ground = NonNullable<Parameters<typeof play>[1]>

/** A run that is lost when nobody stands. I am at 5, 5 with the others beside me. */
async function run(others: string[], ground: Ground = {}) {
  const game = await play(others, { getsUp: false, ...ground })
  const heard = <K extends keyof EngineEventMap>(event: K) => {
    const all: EngineEventMap[K][] = []
    game.engine.events.on(event, (what) => void all.push(what as EngineEventMap[K]))
    return all
  }
  const value = (slot: string): HudSlotValue | undefined =>
    SessionState.get(game.scene(), HudStateComponent)?.values.get(slot)
  return {
    ...game,
    heard,
    value,
    over: heard(EngineEvent.GAME_OVER),
    isOut: (playerId: string) => game.heroOf(playerId).has(SitsOutComponent),
    /** Whether they are seen, and the number on their ring. */
    seen: (playerId: string) => {
      const hero = game.heroOf(playerId)
      return [hero.graphics.isVisible, hero.children.map((child) => child.get(HeroRingComponent)?.number)]
    },
    /** So much of the clock, in whole frames. */
    wait: (ms: number) => game.frame(Math.round(ms / FRAME_MS), FRAME_MS),
    beat: (id: string, playerId: string) => {
      game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, {
        target: { placementId: id },
        source: { playerId },
        amount: 9,
      })
    },
  }
}

/** Two in a game for several, with all its pages and words, that is lost when nobody stands. */
const fight = (actions: readonly ActionData[] = []) =>
  talk(actions, [WHOLE, pad(0)], undefined, [], false, (data) => {
    data.items?.push({ id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand' })
    applyGameSystemsSet(data, { ...data.gameSystems, 'combat-action': { enabled: true, config: {} } })
  })

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a hero without hearts while others play on', async () => {
    await it('sits out for eight seconds and is back beside them with half the hearts', async () => {
      for (const who of [SECOND, ME]) {
        const game = await run([SECOND, THIRD])
        game.hurt(who, 9)
        game.frame()
        expect([game.isOut(who), game.over.length, game.seen(who)]).toStrictEqual([true, 0, [false, []]])
        // Whoever else plays goes away meanwhile.
        const others = [ME, SECOND, THIRD].filter((one) => one !== who)
        for (const other of others) game.walk(other, [0, 1], 24)
        game.wait(SITS_OUT_MS - 1000)
        expect([game.isOut(who), game.hp(who)]).toStrictEqual([true, 0])
        game.wait(1000)
        expect([game.isOut(who), game.hp(who)]).toStrictEqual([false, 3])
        const first = tileOf(game.heroOf(others[0]))
        const [x, y] = tileOf(game.heroOf(who))
        expect(Math.abs(x - first[0]) + Math.abs(y - first[1])).toBe(1)
        expect(game.seen(who)).toStrictEqual([true, [who === ME ? 1 : 2]])
      }
    })

    await it('has a tile of their own when back, also where somebody came to stand meanwhile', async () => {
      const game = await run([SECOND, THIRD])
      game.hurt(SECOND, 9)
      game.frame()
      const [, to] = game.places()
      const scene = game.scene()
      const world = { scene, mapResource: scene.mapResource, events: scene.mapEvents }
      arriveAt(world, game.heroOf(THIRD), { tileX: to[0], tileY: to[1] })
      game.wait(SITS_OUT_MS)
      const places = game.places().map(String)
      expect([game.isOut(SECOND), places[2], new Set(places).size]).toStrictEqual([false, String(to), 3])
    })

    await it('is safe for a moment when back, and strikes no blow with a button held all the while', async () => {
      const game = await run([SECOND])
      const swung = game.heard(EngineEvent.ATTACK_SWUNG)
      game.hurt(SECOND, 9)
      game.frame()
      game.press(SECOND, [Buttons.Face3])
      game.wait(SITS_OUT_MS)
      const until = game.heroOf(SECOND).get(InvulnerableUntilComponent)?.untilMs ?? 0
      const left = until - combatSession(game.scene()).nowMs
      expect([game.isOut(SECOND), left > 1500 && left <= 2000]).toStrictEqual([false, true])
      game.wait(500)
      expect(swung).toHaveLength(0)
    })

    await it('waits no shorter while the game is paused', async () => {
      const game = await run([SECOND])
      game.hurt(SECOND, 9)
      game.wait(SITS_OUT_MS / 2)
      pauseRun(game.scene())
      game.wait(SITS_OUT_MS * 2)
      expect(game.isOut(SECOND)).toBe(true)
      resumeRun(game.scene())
      game.wait(SITS_OUT_MS / 2 - 500)
      expect(game.isOut(SECOND)).toBe(true)
      game.wait(600)
      expect(game.isOut(SECOND)).toBe(false)
    })

    await it('is shown by their row, whose hearts fill until they are back', async () => {
      const game = await run([SECOND])
      game.wait(5000)
      game.hurt(SECOND, 9)
      game.frame()
      const mine = { number: 1, filled: 5, total: 5 }
      const theirs = (filled: number) => ({ rows: [mine, { number: 2, filled, total: 5, rests: 3 }] })
      expect(game.value(HEALTH_SLOT)).toStrictEqual(theirs(0))
      game.wait(SITS_OUT_MS / 2 + 50)
      expect(game.value(HEALTH_SLOT)).toStrictEqual(theirs(1.5))
      game.wait(SITS_OUT_MS / 2 + 50)
      expect(game.value(HEALTH_SLOT)).toStrictEqual({ rows: [mine, { number: 2, filled: 3, total: 5 }] })
    })

    await it('is told of in one line, unless they are back before it is shown', async () => {
      const game = await fight()
      game.news()
      const falls = () =>
        game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId: SECOND }, amount: 9 })
      falls()
      expect(game.news()).toStrictEqual(['Player 2 takes a rest and is back soon'])
      game.engine.mapEvents?.emit(EngineEvent.EVERYBODY_WANTED, {})
      falls()
      game.frame(3)
      game.engine.mapEvents?.emit(EngineEvent.EVERYBODY_WANTED, {})
      expect(game.news()).toStrictEqual([])
    })

    await it('is asked nothing by their gamepad, and does nothing', async () => {
      const game = await run([SECOND])
      game.hurt(SECOND, 9)
      game.frame()
      const [, from] = game.places()
      const pressed = game.heard(EngineEvent.PLAYER_ACTION_PRESSED)
      const swung = game.heard(EngineEvent.ATTACK_SWUNG)
      const entered = game.heard(EngineEvent.PLAYER_TILE_CHANGED)
      game.press(SECOND, [Buttons.Face1, Buttons.Face3], [1, 0])
      game.frame(40)
      expect(game.places()[1]).toStrictEqual(from)
      expect([pressed, swung, entered].map(({ length }) => length)).toStrictEqual([0, 0, 0])
    })

    await it('is not brought back by a potion or a new level', async () => {
      const game = await run([SECOND])
      game.hurt(SECOND, 9)
      game.engine.mapEvents?.emit(EngineEvent.HEAL_REQUESTED, { amount: 3, playerId: SECOND })
      game.engine.mapEvents?.emit(EngineEvent.EXPERIENCE_GAINED, { amount: 500, playerId: SECOND })
      game.frame()
      const live = game.heroOf(SECOND).get(StatsRuntimeComponent)
      expect([game.isOut(SECOND), live?.hp, (live?.level ?? 1) > 1]).toStrictEqual([true, 0, true])
      game.wait(SITS_OUT_MS)
      expect(game.isOut(SECOND)).toBe(false)
    })

    await it('is hurt by nobody, and an enemy goes for whoever stands', async () => {
      const game = await run([SECOND], { things: [enemy('wolf', [5, 10])] })
      for (let i = 0; i < 3; i++) game.walk(SECOND, [0, 1], 20)
      const hurt = game.heard(EngineEvent.DAMAGE_DEALT)
      game.hurt(SECOND, 9)
      hurt.length = 0
      game.wait(5000)
      expect(hurt.length > 0).toBe(true)
      const targets = new Set(hurt.map(({ target }) => ('playerId' in target ? target.playerId : 'somebody else')))
      expect([[...targets], game.isOut(SECOND)]).toStrictEqual([[ME], true])
    })

    await it('is offered nothing for the button', async () => {
      // Wherever they go along unseen, there is something to press.
      const signs = [3, 4, 5, 6, 7, 8].map((x) => ({
        id: `sign-${x}`,
        at: [x, 6] as const,
        components: [
          { type: 'trigger', on: 'action-button' },
          { type: 'actions', actions: [say('Hello')] },
        ],
      }))
      const game = await run([SECOND], { things: signs })
      game.walk(SECOND, [0, 1], 2)
      game.walk(ME, [0, 1], 2)
      const word = () => game.value(ACTION_PROMPT_SLOT) !== undefined
      expect(word()).toBe(true)
      game.hurt(ME, 9)
      game.frame(2)
      expect(word()).toBe(false)
    })

    await it('is not pushed by the blow that puts them out', async () => {
      const game = await run([SECOND], { things: [enemy('wolf', [9, 9], { behaviour: 'stationary', aggroTiles: 1 })] })
      const blow = (amount: number) =>
        game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, {
          target: { playerId: SECOND },
          source: { placementId: 'wolf' },
          amount,
        })
      const isPushed = () => game.heroOf(SECOND).has(KnockbackComponent)
      blow(1)
      expect(isPushed()).toBe(true)
      game.wait(1000)
      blow(9)
      expect([isPushed(), game.isOut(SECOND)]).toStrictEqual([false, true])
    })

    await it('sets nothing off with a step that waited for a list', async () => {
      const gift = { id: 'gift', type: 'set-flag', flag: 'gift', value: true }
      const things = [
        list('scene', [{ id: 'wait', type: 'wait', ms: 500 }]),
        { ...list('gift', [gift]), at: [5, 5] as const },
        { ...list('beside', [gift]), at: [6, 5] as const },
      ]
      const walls = [
        [4, 5],
        [5, 4],
        [5, 6],
      ] as const
      const got = []
      for (const falls of [false, true]) {
        const game = await run([SECOND], { things, walls })
        // There is no other tile, so they stay on this one with me.
        expect(game.places().map(String)).toStrictEqual(['5,5', '5,5'])
        game.step(ME, [2, 9])
        game.step(SECOND, [5, 5])
        if (falls) game.hurt(SECOND, 9)
        game.wait(1000)
        expect([game.isOut(SECOND), game.places().map(String)]).toStrictEqual([falls, ['5,5', '5,5']])
        got.push(SessionState.get(game.scene(), GameSaveStateComponent)?.world.flags.gift)
      }
      expect(got).toStrictEqual([true, undefined])
    })

    await it('lets go of what they stood on, and of the picture', async () => {
      const game = await run([SECOND], { things: plate([8, 5]) })
      const isDown = () => SessionState.get(game.scene(), GameSaveStateComponent)?.world.flags['plate-down']
      const [, [x]] = game.places()
      game.walk(SECOND, [1, 0], (8 - x) * 10)
      expect([game.places()[1], isDown()]).toStrictEqual([[8, 5], true])
      expect(groupMembers(game.scene())).toHaveLength(2)
      game.hurt(SECOND, 9)
      game.frame()
      expect([isDown(), groupMembers(game.scene()).length]).toStrictEqual([false, 1])
    })
  })

  await describe('everybody is back at once', async () => {
    const texts = (game: Awaited<ReturnType<typeof run>>) => {
      const seen: unknown[] = []
      for (const event of [EngineEvent.SHOW_TEXT_REQUESTED, EngineEvent.ASK_REQUESTED] as const) {
        game.engine.events.on(event, () => void seen.push([game.isOut(SECOND), game.hp(SECOND)]))
      }
      return seen
    }

    await it('before the first box of a text or a question', async () => {
      const ask = { id: 'ask', type: 'ask', text: 'Well?', options: [{ id: 'yes', label: 'Yes', actions: [] }] }
      for (const first of [say('Hello'), ask]) {
        const game = await run([SECOND], { things: [list('talk', [first])] })
        const seen = texts(game)
        game.hurt(SECOND, 9)
        game.frame()
        game.step(ME, [2, 9])
        game.frame(3)
        expect(seen.length > 0 && seen.every((one) => JSON.stringify(one) === '[false,3]')).toBe(true)
      }
    })

    await it('before a scene leads anybody', async () => {
      const move = { id: 'go', type: 'move-route', target: 'player', steps: [{ kind: 'walk', dir: 'down', tiles: 1 }] }
      const game = await run([SECOND], { things: [list('scene', [move])] })
      game.hurt(SECOND, 9)
      game.frame()
      game.step(ME, [2, 9])
      game.frame(2)
      expect(game.isOut(SECOND)).toBe(false)
    })

    await it('but not for a list that shows nothing', async () => {
      const quiet = [
        { id: 'flag', type: 'set-flag', flag: 'seen', value: true },
        { id: 'sound', type: 'play-sfx', sound: 'none' },
      ]
      const game = await run([SECOND], { things: [list('quiet', quiet)] })
      game.hurt(SECOND, 9)
      game.frame()
      game.step(ME, [2, 9])
      game.frame(3)
      expect([game.player(ME) !== undefined, game.isOut(SECOND)]).toStrictEqual([true, true])
    })

    await it('at a door, with half the hearts', async () => {
      const game = await run([SECOND], { things: [door('out', [9, 9])] })
      game.hurt(SECOND, 9)
      game.frame()
      game.step(ME, [9, 9])
      await game.arrived()
      expect([game.engine.currentMapId, game.isOut(SECOND), game.hp(SECOND)]).toStrictEqual(['cave', false, 3])
      expect(game.places()).toStrictEqual([
        [6, 6],
        [7, 6],
      ])
      game.wait(SITS_OUT_MS)
      expect([game.hp(SECOND), game.over.length]).toStrictEqual([3, 0])
    })

    await it('and nobody is hurt any more once a door was taken', async () => {
      const wolf = enemy('wolf', [5, 5], { behaviour: 'stationary', attackEveryMs: 200 })
      const left = []
      for (const isLeaving of [false, true]) {
        const game = await run([SECOND], { things: [door('out', [9, 9]), wolf] })
        const hits = game.heard(EngineEvent.DAMAGE_DEALT)
        if (isLeaving) game.step(ME, [9, 9])
        // The other map takes its time.
        game.wait(3000)
        left.push([game.engine.currentMapId, hits.length > 0])
        await game.arrived()
      }
      expect(left).toStrictEqual([
        ['room', true],
        ['room', false],
      ])
    })

    await it('when whoever still stood stops playing', async () => {
      const game = await run([SECOND])
      game.hurt(ME, 9)
      game.frame()
      game.sit()
      game.frame(2)
      expect([game.isOut(ME), game.hp(ME), game.over.length]).toStrictEqual([false, 3, 0])
    })
  })

  await describe('a save while somebody sits out', async () => {
    await it('wakes nobody, and has them back beside the others', async () => {
      const game = await run([SECOND])
      game.hurt(SECOND, 9)
      game.walk(ME, [0, 1], 24)
      const file = await game.save()
      expect([game.isOut(SECOND), game.hp(SECOND)]).toStrictEqual([true, 0])
      const [mine, theirs] = game.places()
      await game.load(file)
      expect([game.isOut(SECOND), game.hp(SECOND), game.places()]).toStrictEqual([false, 3, [mine, theirs]])
      expect(Math.abs(mine[0] - theirs[0]) + Math.abs(mine[1] - theirs[1])).toBe(1)
    })

    await it('is made by itself after a beaten enemy, and they stay out', async () => {
      const game = await run([SECOND], {
        things: [enemy('slime', [11, 11], { behaviour: 'stationary', aggroTiles: 1 })],
      })
      Object.assign(SessionState.get(game.scene(), SaveSessionComponent) ?? {}, { msSinceAutosave: AUTOSAVE_GAP_MS })
      const files = game.files.length
      game.hurt(SECOND, 9)
      game.frame()
      game.beat('slime', ME)
      game.wait(1000)
      await later()
      expect([game.files.length - files, game.isOut(SECOND), game.hp(SECOND)]).toStrictEqual([1, true, 0])
      await game.load(structuredClone(game.files.at(-1) as SaveFile))
      // Whoever goes on from a save made by itself has rested.
      expect([game.isOut(SECOND), game.hp(SECOND)]).toStrictEqual([false, 5])
      expect(tileOf(game.heroOf(SECOND))).toStrictEqual([6, 5])
    })

    await it('may be made while the first hero sits out', async () => {
      const game = await run([SECOND])
      game.hurt(ME, 9)
      game.frame()
      await game.load(await game.save())
      expect([game.isOut(ME), game.hp(ME), game.hp(SECOND)]).toStrictEqual([false, 3, 5])
    })
  })

  await describe('the end of the game', async () => {
    await it('comes once, when the last one has no hearts, whoever that is', async () => {
      for (const order of [
        [ME, SECOND, THIRD],
        [THIRD, SECOND, ME],
      ]) {
        const game = await run([SECOND, THIRD])
        const ends: number[] = []
        for (const who of order) {
          game.hurt(who, 9)
          game.frame()
          ends.push(game.over.length)
        }
        expect(ends).toStrictEqual([0, 0, 1])
        // Only the last one lies there; the others are not to be seen.
        const lies = (who: string) => game.heroOf(who).graphics.onPreDraw !== undefined
        expect(order.map(lies)).toStrictEqual([false, false, true])
        game.wait(SITS_OUT_MS * 2)
        expect([game.over.length, order.map(game.hp)]).toStrictEqual([1, [0, 0, 0]])
      }
    })

    await it('stays the end when somebody would be back in that very frame', async () => {
      const game = await run([SECOND], { things: [enemy('wolf', [5, 5], { behaviour: 'stationary' })] })
      game.hurt(SECOND, 9)
      const live = game.heroOf(ME).get(StatsRuntimeComponent)
      if (live) live.hp = 1
      game.engine.events.on(EngineEvent.DAMAGE_DEALT, () => {
        const rest = game.heroOf(SECOND).get(SitsOutComponent)
        if (rest) rest.leftMs = 1
      })
      for (let i = 0; i < 70 && game.over.length === 0; i++) game.wait(FRAME_MS)
      expect([game.over.length, game.isOut(SECOND), game.hp(SECOND)]).toStrictEqual([1, true, 0])
    })

    await it('comes once when two fall in one moment', async () => {
      const game = await run([SECOND])
      game.hurt(ME, 9)
      game.hurt(SECOND, 9)
      game.wait(SITS_OUT_MS * 2)
      expect(game.over).toHaveLength(1)
    })

    await it('comes at once for one who plays alone, also after the others stopped', async () => {
      const game = await run([SECOND])
      game.sit()
      game.hurt(ME, 9)
      expect([game.over.length, game.isOut(ME)]).toStrictEqual([1, false])
    })

    await it('never comes where the game lets heroes get up, and nobody sits out', async () => {
      const game = await run([SECOND], { getsUp: true })
      for (const who of [SECOND, ME]) {
        game.hurt(who, 9)
        game.frame()
      }
      expect([game.over.length, game.isOut(ME), game.isOut(SECOND)]).toStrictEqual([0, false, false])
      expect([game.hp(ME), game.hp(SECOND)]).toStrictEqual([5, 5])
    })

    await it('leaves nobody sitting out in the next run', async () => {
      const game = await run([SECOND])
      game.hurt(SECOND, 9)
      game.frame()
      game.engine.setRuntimeMode(false)
      game.frame()
      expect(game.heroOf(SECOND).has(SitsOutComponent)).toBe(false)
      game.engine.setRuntimeMode(true)
      game.frame(2)
      expect([game.isOut(SECOND), game.hp(SECOND)]).toStrictEqual([false, 5])
      expect(game.seen(SECOND)).toStrictEqual([true, [2]])
    })
  })

  await describe('what is theirs while they sit out', async () => {
    await it('has their friends go on behind whoever leads', async () => {
      const person = (id: string, at: Tile) => ({
        id,
        at,
        components: [
          { type: 'movement', tilesPerSec: 6 },
          { type: 'trigger', on: 'action-button' },
          { type: 'actions', actions: [JOIN] },
        ],
      })
      const game = await run([SECOND], { things: [person('ann', [8, 8]), person('ben', [8, 2])] })
      const asks = (playerId: string, tileY: number) => {
        game.engine.mapEvents?.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId, tileX: 7, tileY, facing: 'right' })
        game.frame(60)
      }
      asks(SECOND, 8)
      asks(ME, 2)
      const friendOf = (playerId: string) =>
        game.entities().find((e) => e.isActive && e.get(CompanionComponent)?.playerId === playerId) as Actor
      const far = (playerId: string) => {
        const [mine, theirs] = [tileOf(game.heroOf(ME)), tileOf(friendOf(playerId))]
        return Math.abs(mine[0] - theirs[0]) + Math.abs(mine[1] - theirs[1])
      }
      game.hurt(SECOND, 9)
      for (const stick of [
        [0, 1],
        [-1, 0],
      ] as const) {
        game.walk(ME, [...stick], 40)
        game.frame(40)
      }
      // One line behind me, mine before hers.
      expect([far(ME), far(SECOND)]).toStrictEqual([1, 2])
      game.wait(SITS_OUT_MS)
      expect([game.isOut(SECOND), friendOf(SECOND).get(CompanionComponent)?.following]).toStrictEqual([false, true])
    })

    await it('has somebody else read on in their talk', async () => {
      const game = await fight([say('Hello')])
      const falls = (playerId: string) =>
        game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount: 9 })
      for (const [who, other, theirs, others] of [
        [SECOND, 1, () => game.button(0, Buttons.Face1), () => game.key(Keys.Enter)],
        [ME, 2, () => game.key(Keys.Enter), () => game.button(0, Buttons.Face1)],
      ] as const) {
        game.begin(who)
        expect([game.text(), game.number()]).toStrictEqual(['Hello', 3 - other])
        // By a blow that was on its way as the talk began.
        falls(who)
        game.frame()
        expect(game.number()).toBe(other)
        theirs()
        expect(game.text()).toBe('Hello')
        others()
        expect(game.text()).toBe(null)
        game.engine.mapEvents?.emit(EngineEvent.EVERYBODY_WANTED, {})
        game.frame(3)
      }
    })

    await it('lets them look into their bag, where nothing can be used', async () => {
      const game = await fight()
      game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'sword', qty: 1, playerId: SECOND })
      const sword = () => {
        game.press(0, 'pause')
        game.pick(0, 'bag')
        const found = game.page()?.rows.find(({ id }) => id.includes('sword'))
        game.press(0, 'pause')
        return found && [found.kind, found.disabled]
      }
      expect(sword()).toStrictEqual([undefined, undefined])
      game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId: SECOND }, amount: 9 })
      game.frame()
      expect(sword()).toStrictEqual([undefined, USE_REFUSED[SaveRefusal.Defeated]])
    })
  })
}
