/** Whom the hints on the picture are for where several play: each has words of their own, with their number and their device. Really played, so it needs a canvas. */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, Keys } from 'excalibur'
import { type HudSlotValue, HudStateComponent } from '../components/index.ts'
import { slotOfPlayer } from '../game-systems/hud-slot-spec.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { StoragePlayerOptions } from '../services/player-options.ts'
import { isStickExplained, WALK_HINT_SLOT } from '../services/walk-hint.ts'
import { ACTION_PROMPT_SLOT } from '../systems/action-prompt.system.ts'
import { EngineEvent } from '../types/index.ts'
import type { Seat } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import { company } from './play-along-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { door, play, SECOND, THIRD } from './seated-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

const HALVES: Seat[] = [
  { playerId: ME, source: { kind: 'keyboard', part: 'left' } },
  { playerId: SECOND, source: { kind: 'keyboard', part: 'right' } },
]
const sign = (id: string, at: Tile) => ({
  id,
  at,
  components: [
    { type: 'trigger', on: 'action-button' },
    { type: 'dialogue', lines: ['Hello'] },
  ],
})
const wolf = (at: Tile) => ({
  id: 'wolf',
  at,
  components: [
    { type: 'stats', maxHp: 90 },
    { type: 'hurtbox' },
    { type: 'hostile', behaviour: 'stationary', aggroTiles: 1, contactDamage: 0 },
  ],
})

/** What a slot says and to whom: `1+2 Read`. Without a number it is for the one who plays alone. */
function said(value: HudSlotValue | undefined): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object') return []
  if ('lines' in value) return value.lines.map(({ text, players }) => `${players.join('+')} ${text}`)
  return 'text' in value ? [value.players ? `${value.players.join('+')} ${value.text}` : value.text] : []
}

type Ground = NonNullable<Parameters<typeof play>[1]>

/** `knows`: whoever this device belongs to has walked with keys before. */
async function run(others: string[], ground: Ground = {}, knows = true) {
  const game = await play(others, ground)
  const options = new StoragePlayerOptions()
  options.set({ walksByKeys: knows })
  game.engine.setPlayerOptions(options)
  game.frame()
  const slot = (id: string) => said(SessionState.get(game.scene(), HudStateComponent)?.values.get(id))
  return {
    ...game,
    options,
    slot,
    /** What stands at each thing, in the order of those it is for. */
    prompts: () => [1, 2, 3, 4].map((number) => slot(slotOfPlayer(ACTION_PROMPT_SLOT, number))),
    drawn: () =>
      game
        .scene()
        .entities.filter(({ name, isActive }) => isActive && name.startsWith(`hud-${ACTION_PROMPT_SLOT}`))
        .map(({ name }) => name.slice('hud-'.length)),
    attack: () => slot('attack-hint'),
    /** `playerId` has walked so many tiles. */
    steps(playerId: string, times: number) {
      for (let tileX = 0; tileX < times; tileX++)
        game.engine.mapEvents?.emit(EngineEvent.WALKED_ONTO_TILE, { playerId, tileX, tileY: 0, properties: {} })
      game.frame()
    },
    walkHint: () => slot(WALK_HINT_SLOT),
    swing(playerId: string) {
      game.press(playerId, [Buttons.Face3])
      game.frame()
      game.press(playerId, [])
      game.frame()
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the word for the button, where several play', async () => {
    await it('is there for each of them at their own thing, with their number', async () => {
      const game = await run([SECOND], { things: [sign('mine', [5, 4]), sign('theirs', [9, 9])] })
      game.put(SECOND, [7, 9])
      expect(game.prompts()).toStrictEqual([['1 Space: Read'], [], [], []])
      game.put(SECOND, [9, 8])
      expect(game.prompts()).toStrictEqual([['1 Space: Read'], ['2 Read'], [], []])
      expect(game.drawn().sort()).toStrictEqual(['prompt', 'prompt:2'])
      // Neither lies on anybody.
      const about = SessionState.get(game.scene(), HudStateComponent)?.about
      const heroes = [game.heroOf(ME), game.heroOf(SECOND)]
      for (const slot of game.drawn()) expect(heroes.every((hero) => about?.get(slot)?.includes(hero))).toBe(true)
      game.put(ME, [2, 9])
      expect(game.prompts()).toStrictEqual([[], ['2 Read'], [], []])
    })

    await it('is one for those at the same thing, with a plate for each', async () => {
      const game = await run([SECOND, THIRD], { things: [sign('one', [5, 4])] })
      game.put(SECOND, [4, 4])
      game.put(THIRD, [6, 4])
      expect(game.prompts()).toStrictEqual([['1 Space: Read', '2+3 Read'], [], [], []])
      game.put(ME, [2, 9])
      expect(game.prompts()).toStrictEqual([[], ['2+3 Read'], [], []])
    })

    await it('names the key of each half of the keyboard', async () => {
      const game = await run([SECOND], { things: [sign('one', [5, 4])] })
      game.engine.setSeats(HALVES)
      game.put(SECOND, [4, 4])
      expect(game.prompts()[0]).toStrictEqual(['1 F: Read', '2 Enter: Read'])
      // Whoever plays on alone has every key again, and no number.
      game.sit()
      game.frame()
      expect(game.prompts()).toStrictEqual([['Space: Read'], [], [], []])
    })

    await it('says nothing to somebody whose gamepad is gone', async () => {
      const game = await run([SECOND], { things: [sign('one', [9, 9])] })
      game.put(SECOND, [9, 8])
      expect(game.prompts()[1]).toStrictEqual(['2 Read'])
      game.pull(SECOND)
      game.frame(2)
      expect(game.prompts()).toStrictEqual([[], [], [], []])
    })
  })

  await describe('how one hits, where several play', async () => {
    await it('is told to one after the other, and to nobody who has done it', async () => {
      const game = await run([SECOND, THIRD], { things: [wolf([5, 7])] })
      expect(game.attack()).toStrictEqual([`1 ${MENU_WORDS.attackKey.en}`])
      // Who swings before their turn needs no telling.
      game.swing(THIRD)
      expect(game.attack()).toStrictEqual([`1 ${MENU_WORDS.attackKey.en}`])
      game.holdKeys([Keys.X])
      game.frame()
      game.holdKeys([])
      game.frame()
      expect(game.attack()).toStrictEqual([`2 ${MENU_WORDS.attackByPad.en}`])
      game.swing(SECOND)
      expect(game.attack()).toStrictEqual([])
    })

    await it('stays with whoever reads it, and is for whoever is near', async () => {
      const game = await run([SECOND], { things: [wolf([9, 9])] })
      game.put(ME, [1, 1])
      game.put(SECOND, [9, 7])
      expect(game.attack()).toStrictEqual([`2 ${MENU_WORDS.attackByPad.en}`])
      game.put(ME, [8, 9])
      expect(game.attack()).toStrictEqual([`2 ${MENU_WORDS.attackByPad.en}`])
      game.swing(SECOND)
      expect(game.attack()).toStrictEqual([`1 ${MENU_WORDS.attackKey.en}`])
    })

    await it('is known behind a door by those who knew it, and by nobody else', async () => {
      const game = await run([SECOND], { things: [wolf([5, 7]), door('out', [2, 9])] })
      game.swing(SECOND)
      game.step(ME, [2, 9])
      await game.arrived()
      expect([game.scene().mapResource.mapData.id, game.learned()]).toStrictEqual(['cave', [SECOND]])
    })

    await it('is told to whoever comes in the place of somebody who left', async () => {
      const game = await run([SECOND], { things: [wolf([5, 7])] })
      game.swing(SECOND)
      expect(game.learned()).toStrictEqual([SECOND])
      game.sit()
      game.frame()
      game.sit(SECOND)
      game.frame(2)
      expect(game.learned()).toStrictEqual([])
    })
  })

  await describe('how one walks, where several play', async () => {
    await it('is told to each who has come, until they have walked, whatever this device knows of its player', async () => {
      const game = await run([SECOND, THIRD])
      expect(game.walkHint()).toStrictEqual([`2 ${MENU_WORDS.walkByPad.en}`])
      game.steps(SECOND, 2)
      expect(game.walkHint()).toStrictEqual([`3 ${MENU_WORDS.walkByPad.en}`])
      game.steps(THIRD, 1)
      expect(game.walkHint()).toStrictEqual([`3 ${MENU_WORDS.walkByPad.en}`])
      game.steps(THIRD, 1)
      expect(game.walkHint()).toStrictEqual([])
      expect([game.options.walksByKeys, game.options.walksByFinger]).toStrictEqual([true, false])
    })

    await it('says nothing about the person this device belongs to when somebody else has walked', async () => {
      const game = await run([SECOND], {}, false)
      expect(game.walkHint()).toStrictEqual([`1 ${MENU_WORDS.walkByKeys.en}`])
      game.steps(SECOND, 3)
      expect([game.walkHint(), game.options.walksByKeys]).toStrictEqual([[`1 ${MENU_WORDS.walkByKeys.en}`], false])
      game.steps(ME, 2)
      expect([game.walkHint(), game.options.walksByKeys]).toStrictEqual([[], true])
    })

    await it('is not told again behind a door', async () => {
      const game = await run([SECOND, THIRD], { things: [door('out', [2, 9])] })
      game.steps(SECOND, 2)
      game.step(ME, [2, 9])
      await game.arrived()
      game.frame(3)
      expect([game.scene().mapResource.mapData.id, game.walkHint()]).toStrictEqual([
        'cave',
        [`3 ${MENU_WORDS.walkByPad.en}`],
      ])
    })

    await it('goes to the first player first, and only a click of theirs leads anybody', async () => {
      const game = await run([SECOND], {}, false)
      game.engine.setSeats(HALVES)
      game.frame()
      expect(game.walkHint()).toStrictEqual([`1 ${MENU_WORDS.walkByLeftKeys.en}`])
      game.options.set({ walksByKeys: true })
      game.frame()
      expect(game.walkHint()).toStrictEqual([`2 ${MENU_WORDS.walkByArrowKeys.en}`])
    })

    await it('brings the stick to the screen for the first player alone', async () => {
      const game = await run([SECOND], {}, false)
      game.engine.setSeats([
        { playerId: ME, source: { kind: 'touch' } },
        { playerId: SECOND, source: { kind: 'gamepad', place: 1 } },
      ])
      game.frame()
      expect([game.walkHint(), isStickExplained(game.scene())]).toStrictEqual([
        [`1 ${MENU_WORDS.walkByFinger.en}`],
        true,
      ])
      game.options.set({ walksByFinger: true })
      game.frame()
      expect([game.walkHint(), isStickExplained(game.scene())]).toStrictEqual([[`2 ${MENU_WORDS.walkByPad.en}`], false])
    })
  })

  await describe('that somebody can play along', async () => {
    const ROOM = 'Somebody wants to play along? Press P'
    const begin = async (players: number | undefined, things: Ground['things'] = []) => {
      const game = await company(players, { things })
      game.engine.setPlayerOptions(new StoragePlayerOptions())
      return {
        ...game,
        walk(frames = 60) {
          game.held.add(Keys.Down)
          game.frame(frames)
          game.held.clear()
        },
      }
    }

    await it('is said once to whoever plays alone, after they have walked', async () => {
      const game = await begin(2)
      expect(game.news(60)).toStrictEqual([])
      game.walk()
      expect(game.news()).toStrictEqual([ROOM])
      game.walk(20)
      expect(game.news()).toStrictEqual([])
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.walk()
      expect(game.news()).toStrictEqual([ROOM])
    })

    await it('is not said again behind a door', async () => {
      const game = await begin(2, [door('out', [5, 9])])
      game.walk(45)
      expect(game.news(20)).toStrictEqual([ROOM])
      game.news()
      game.walk(60)
      await game.arrived()
      game.held.add(Keys.Up)
      game.frame(60)
      game.held.clear()
      expect([game.scene().mapResource.mapData.id, game.news()]).toStrictEqual(['cave', []])
    })

    await it('is no word in a game for one', async () => {
      const game = await begin(undefined)
      game.walk()
      expect(game.news()).toStrictEqual([])
    })

    await it('names the button of what they play with', async () => {
      const pad = await begin(2)
      pad.hold(0, [], [0, 1])
      pad.frame(60)
      pad.hold(0)
      expect(pad.news()).toStrictEqual(['Somebody wants to play along? Press the small button on the right'])
      const finger = await begin(2)
      finger.finger()
      finger.walk()
      expect(finger.news()).toStrictEqual(['Somebody wants to play along? Tap on pause at the top'])
    })

    await it('is not said once somebody came, or whoever plays alone has seen the page', async () => {
      const looked = await begin(2)
      looked.press('keys', 'pause')
      looked.pick('keys', 'players')
      looked.press('keys', 'back')
      looked.press('keys', 'pause')
      looked.walk()
      expect(looked.news()).toStrictEqual([])
      const came = await begin(2)
      came.engine.setSeats(HALVES)
      came.walk()
      expect(came.news()).toStrictEqual(['Player 2 plays along'])
      came.engine.setSeats([])
      came.walk()
      expect(came.news().filter((line) => line === ROOM)).toStrictEqual([])
    })

    await it('is not said in a test run that began for several', async () => {
      const begun = async (seats: readonly Seat[]) => {
        const game = await begin(2)
        game.engine.setRuntimeMode(false)
        game.frame(2)
        game.engine.setRuntimeMode(true, { company: seats })
        game.onThisClock()
        game.look()
        return game
      }
      const alone = await begun([])
      expect(alone.pageId()).toBe('come-in')
      alone.press('keys', 'back')
      alone.walk()
      expect([alone.pageId(), alone.seats(), alone.news()]).toStrictEqual([null, [], []])
      const two = await begun(HALVES)
      two.walk()
      expect(two.news()).toStrictEqual([])
      two.engine.setSeats([])
      two.walk()
      expect(two.news().includes(ROOM)).toBe(false)
    })

    await it('gives way to the news that somebody came', async () => {
      const game = await begin(2)
      game.walk(45)
      expect(game.news(20)).toStrictEqual([ROOM])
      game.engine.setSeats(HALVES)
      expect(game.news()).toStrictEqual(['Player 2 plays along'])
    })

    await it('does not come again to whoever pauses while they read it', async () => {
      const game = await begin(2)
      game.walk(45)
      expect(game.news(20)).toStrictEqual([ROOM])
      game.press('keys', 'pause')
      game.press('keys', 'pause')
      expect([game.pageId(), game.news()]).toStrictEqual([null, []])
    })
  })
}
