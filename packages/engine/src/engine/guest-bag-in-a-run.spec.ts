/**
 * What somebody at another device does with what is in their bag: they ask, and whoever leads
 * the run decides. Two whole engines with a line between them.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Keys } from 'excalibur'
import {
  ControlLockComponent,
  GameSaveStateComponent,
  SitsOutComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { AWAY_MS } from '../play-line/run-leader.ts'
import { BagWait } from '../services/bag-refusal.ts'
import { SaveRefusal } from '../services/save-refusal.ts'
import { USE_REFUSED } from '../services/menu-words.ts'
import { SITS_OUT_MS } from '../services/sitting-out.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { atADoor } from './door-rig.ts'
import { english, type GuestRig, inATalk, NEXT_ROOM, text, withMenu } from './guest-menu-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { say } from './talk-rig.ts'
import { GUEST, type TwoDevices } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

const APPLE = 'bag-apple'
const HOLD = 'bag-hold-sword'
const PUT_DOWN = 'bag-off-sword'

type Things = Readonly<Record<string, number>>

/** Somebody at another device with `things` in their bag and two hearts gone. */
async function withBag<T extends GuestRig = GuestRig>(
  things: Things,
  options: TwoDevices = {},
  start: (options: TwoDevices) => Promise<T> = withMenu as unknown as (options: TwoDevices) => Promise<T>,
) {
  /** The words they have sent, and what brings one more. */
  const words: { kind: string; payload: unknown }[] = []
  let send: (word: { kind: string; payload: unknown }) => void = () => {}
  const rig = await start({
    ...options,
    onLine: ({ guest }) => {
      send = guest.send.bind(guest)
      guest.send = (word) => {
        words.push(word as (typeof words)[number])
        send(word as (typeof words)[number])
      }
    },
  })
  const lead = () => rig.leader.game.scene()
  for (const [itemId, qty] of Object.entries(things)) rig.leader.game.engine.setBagItem(GUEST, itemId, qty)
  rig.hurt(GUEST, 2)
  await rig.pass(1500)
  const mine = (playerId = GUEST) => SessionState.get(lead(), GameSaveStateComponent)?.record.players[playerId]
  const picked: string[] = []
  rig.leader.game.engine.events.on(EngineEvent.BAG_ROW_PICKED, ({ row }) => picked.push(row))
  return Object.assign(rig, {
    lead,
    mine,
    picked,
    asked: () => words.filter(({ kind }) => kind === 'play/bag'),
    /** Say `payload` as if it was asked for on their page. */
    async ask(payload: unknown) {
      send({ kind: 'play/bag', payload })
      await rig.pass(300)
    },
    /** The number of the scene that is on. */
    number: () => (words.findLast(({ kind }) => kind === 'play/ready')?.payload as { scene: number }).scene,
    hp: (playerId = GUEST) => rig.hero(rig.leader, playerId)?.get(StatsRuntimeComponent)?.hp,
    async openBag() {
      await rig.key(Keys.P)
      await rig.pick('bag')
    },
    refused: () => rig.page()?.rows.flatMap(({ disabled }) => (disabled ? [disabled] : [])) ?? [],
  })
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the bag of somebody who plays along', async () => {
    await it('gives what they use: once, to them, in the game that goes on', async () => {
      const rig = await withBag({ apple: 2 })
      expect(rig.hp()).toBe(3)
      await rig.openBag()
      await rig.pick(APPLE)
      expect(rig.menu()).toBe(null)
      await rig.pass(400)
      expect([rig.hp(), rig.hp(ME), rig.mine()?.bag.apple, rig.picked]).toStrictEqual([4, 5, 1, [APPLE]])
      expect(rig.hero(rig.guest, GUEST)?.get(StatsRuntimeComponent)?.hp).toBe(4)
      await rig.openBag()
      expect(rig.labels()).toStrictEqual(['Back', '0 coins', 'Apple'])
    })

    await it('puts on and takes off on the page, which stays open', async () => {
      const rig = await withBag({ sword: 1 })
      await rig.openBag()
      // An empty hand has taken it by itself.
      await rig.pick(PUT_DOWN)
      await rig.pass(400)
      expect([rig.page()?.id, rig.rows(), rig.mine()?.equipped.hand]).toStrictEqual([
        'bag',
        ['back', 'purse', HOLD],
        undefined,
      ])
      // The cursor is still on it.
      await rig.key(Keys.Enter)
      await rig.pass(400)
      expect([rig.rows(), rig.mine()?.equipped.hand]).toStrictEqual([['back', 'purse', PUT_DOWN], 'sword'])
      expect(rig.mine(ME)?.equipped.hand).toBe(undefined)
      // Neither has stopped anybody.
      expect(SessionState.get(rig.lead(), ControlLockComponent)).toBe(null)
    })

    await it('does it once for two presses the answer is too slow for', async () => {
      const rig = await withBag({ sword: 1, apple: 1 }, { weather: { delayMs: 250 } })
      await rig.openBag()
      await rig.pick(PUT_DOWN)
      await rig.key(Keys.Enter)
      expect(rig.asked().length).toBe(2)
      await rig.pass(1000)
      expect([rig.mine()?.equipped.hand, rig.rows().includes(HOLD)]).toStrictEqual([undefined, true])
      await rig.pick(APPLE)
      // As from a page that is as quickly open again.
      await rig.ask({ scene: rig.number(), row: APPLE })
      await rig.pass(1000)
      expect([rig.asked().length, rig.hp(), rig.mine()?.bag.apple ?? 0]).toStrictEqual([3, 4, 0])
    })

    await it('does nothing with what is gone at the leader meanwhile', async () => {
      const rig = await withBag({ sword: 1, apple: 1 }, { weather: { delayMs: 250 } })
      const { engine } = rig.leader.game
      await rig.openBag()
      await rig.pick(PUT_DOWN)
      await rig.pick(APPLE)
      // A list has given both to somebody else, before a word of it has come.
      for (const itemId of ['sword', 'apple']) {
        engine.setBagItem(GUEST, itemId, 0)
        engine.setBagItem(ME, itemId, 1)
      }
      await rig.pass(1000)
      expect([rig.picked, rig.hp(), rig.hp(ME)]).toStrictEqual([[PUT_DOWN, APPLE], 3, 5])
      expect([rig.mine()?.bag, rig.mine(ME)?.bag]).toStrictEqual([{}, { sword: 1, apple: 1 }])
      await rig.openBag()
      expect(rig.rows()).toStrictEqual(['back', 'purse', 'empty'])
    })

    await it('comes late, and once, when the line was silent for a moment', async () => {
      const rig = await withBag({ apple: 2 })
      await rig.openBag()
      rig.line.cut(true)
      await rig.pick(APPLE)
      await rig.pass(800)
      expect([rig.asked().length, rig.picked, rig.mine()?.bag.apple]).toStrictEqual([1, [], 2])
      rig.line.cut(false)
      await rig.pass(1000)
      expect([rig.picked, rig.mine()?.bag.apple, rig.hp()]).toStrictEqual([[APPLE], 1, 4])
    })

    await it('cannot be used while the line stays silent, and what was asked for before is forgotten', async () => {
      const rig = await withBag({ apple: 2 })
      await rig.openBag()
      rig.line.cut(true)
      await rig.pick(APPLE)
      await rig.openBag()
      await rig.pass(AWAY_MS)
      expect(rig.refused()).toStrictEqual([USE_REFUSED[BagWait.Pause]])
      await rig.pick(APPLE)
      expect(rig.asked().length).toBe(1)
      // Their hero is off the map at the leader's, so nobody is there to eat it.
      expect(rig.hero(rig.leader, GUEST)).toBe(null)
      rig.line.cut(false)
      await rig.pass(1000)
      expect([rig.asked().length, rig.picked, rig.mine()?.bag.apple, rig.hp()]).toStrictEqual([1, [], 2, 3])
      expect([rig.page()?.id, rig.refused()]).toStrictEqual(['bag', []])
    })

    for (const [what, isHeard] of [
      ['is still there when the word got lost with it', false],
      ['is used once when only the answer got lost', true],
    ] as const) {
      await it(`says what is true over the next line: what was picked just before the first broke ${what}`, async () => {
        const left = isHeard ? 1 : 2
        const rig = await withBag({ apple: 2 }, { weather: { delayMs: 150 } }, async (options) => {
          const two = await withMenu(options)
          return Object.assign(two, await atADoor(two))
        })
        const bags = () =>
          [rig.leader, rig.guest].map(({ game }) => game.engine.getRuntimeSnapshot()?.players[GUEST]?.bag.apple ?? 0)
        const { line, ticket } = rig.fox
        await rig.openBag()
        if (!isHeard) line.cut(true)
        // In the moment the leader hears it, no answer is on its way yet.
        rig.eachFrame(() => {
          if (rig.picked.length > 0) line.hangUp()
        })
        await rig.pick(APPLE)
        await rig.pass(1000)
        rig.eachFrame(() => {})
        line.hangUp()
        await rig.pass(AWAY_MS)
        expect([rig.picked.length, bags()[0]]).toStrictEqual([isHeard ? 1 : 0, left])
        await rig.comes('Fox', ticket)
        await rig.pass(1500)
        expect([rig.picked.length, rig.hp(), bags()]).toStrictEqual([isHeard ? 1 : 0, 5 - left, [left, left]])
        // And it is no word that was lost for good: a new press counts.
        if (!rig.menu()) await rig.key(Keys.P)
        if (rig.page()?.id !== 'bag') await rig.pick('bag')
        await rig.pick(APPLE)
        await rig.pass(1000)
        expect([rig.hp(), bags()]).toStrictEqual([6 - left, [left - 1, left - 1]])
      })
    }

    await it('stays with the others when the line is gone for good', async () => {
      const rig = await withBag({ apple: 1 })
      await rig.openBag()
      rig.line.cut(true)
      await rig.pick(APPLE)
      rig.line.hangUp()
      await rig.pass(1000)
      expect([rig.picked, rig.mine(ME)?.bag.apple, rig.hp(ME)]).toStrictEqual([[], 1, 5])
    })

    await it('says why not while a list has everybody, and is not heard then', async () => {
      const rig = await withBag({ apple: 1, sword: 1 }, {}, (options) => inATalk(undefined, options))
      expect(text(rig, 'guest')).toBe('Hello')
      await rig.openBag()
      expect(rig.refused()).toStrictEqual([USE_REFUSED[SaveRefusal.Busy], USE_REFUSED[SaveRefusal.Busy]])
      await rig.pick(PUT_DOWN)
      expect([rig.page()?.id, rig.asked()]).toStrictEqual(['bag', []])
      for (const row of [APPLE, PUT_DOWN]) await rig.ask({ scene: rig.number(), row })
      expect([rig.picked, rig.mine()?.bag.apple, rig.mine()?.equipped.hand]).toStrictEqual([[], 1, 'sword'])
      expect(text(rig, 'leader')).toBe('Hello')
      // The page hears it when the talk is over.
      for (let i = 0; i < 2; i++) {
        rig.leader.game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
        await rig.pass(400)
      }
      expect([rig.page()?.id, rig.refused()]).toStrictEqual(['bag', []])
    })

    await it('says why not while they sit out, and is not heard then', async () => {
      const rig = await withBag({ apple: 1 }, { getsUp: false })
      await rig.openBag()
      rig.hurt(GUEST, 9)
      await rig.pass(400)
      expect(rig.refused()).toStrictEqual([USE_REFUSED[SaveRefusal.Defeated]])
      await rig.ask({ scene: rig.number(), row: APPLE })
      expect([rig.picked, rig.mine()?.bag.apple]).toStrictEqual([[], 1])
      await rig.pass(SITS_OUT_MS)
      expect([rig.hero(rig.leader, GUEST)?.has(SitsOutComponent), rig.refused()]).toStrictEqual([false, []])
    })

    await it('says why not in a pause of the leader’s, and is not heard then', async () => {
      const rig = await withBag({ apple: 1 })
      await rig.openBag()
      rig.leader.game.engine.pauseRun()
      await rig.pass(400)
      expect(rig.refused()).toStrictEqual([USE_REFUSED[BagWait.Pause]])
      await rig.ask({ scene: rig.number(), row: APPLE })
      rig.leader.game.engine.resumeRun()
      await rig.pass(400)
      expect([rig.picked, rig.mine()?.bag.apple, rig.refused()]).toStrictEqual([[], 1, []])
    })

    await it('comes too late behind a door, and nothing is gone', async () => {
      const rig = await withBag({ apple: 1 }, { weather: { delayMs: 250 } })
      await rig.openBag()
      const before = rig.number()
      await rig.pick(APPLE)
      await rig.leader.game.engine.loadMap('cave', NEXT_ROOM)
      await rig.pass(1500)
      expect([rig.asked().length, rig.picked, rig.mine()?.bag.apple]).toStrictEqual([1, [], 1])
      expect(rig.number()).not.toBe(before)
      await rig.openBag()
      await rig.pick(APPLE)
      await rig.pass(800)
      expect([rig.picked, rig.mine()?.bag.apple ?? 0]).toStrictEqual([[APPLE], 0])
    })

    await it('is theirs alone, whatever is said on the line', async () => {
      const rig = await withBag({ apple: 1 })
      rig.leader.game.engine.setBagItem(ME, 'sword', 1)
      const scene = rig.number()
      const nonsense = [null, 7, {}, { scene }, { row: APPLE }, { scene, row: 3 }, { scene: scene - 1, row: APPLE }]
      for (const payload of nonsense) await rig.ask(payload)
      expect(rig.picked).toStrictEqual([])
      for (const row of [PUT_DOWN, 'bag-keep-apple', 'back']) await rig.ask({ scene, row, playerId: ME })
      const [mine, theirs] = [rig.mine(ME), rig.mine()]
      expect([mine?.equipped.hand, mine?.bag.sword, theirs?.equipped.hand, theirs?.bag.apple]).toStrictEqual([
        'sword',
        1,
        undefined,
        1,
      ])
    })

    await it('does nothing for somebody who plays nobody', async () => {
      const rig = await withBag({ apple: 1 }, { players: 1 })
      await rig.ask({ scene: rig.number(), row: APPLE })
      expect([rig.along.plays, rig.picked]).toStrictEqual([null, []])
    })

    await it('has something to read in it, which is theirs to read', async () => {
      const letter = { id: 'letter', name: 'Letter', use: { actions: [say('Dear you')] } } as unknown as ItemDefinition
      const rig = await withBag({ letter: 1 }, { items: [letter] })
      await rig.openBag()
      await rig.pick('bag-letter')
      await rig.pass(400)
      expect([text(rig, 'leader'), text(rig, 'guest')]).toStrictEqual(['Dear you', 'Dear you'])
      rig.leader.wish = { actionHeld: true }
      await rig.pass(600)
      rig.leader.wish = {}
      expect(text(rig, 'leader')).toBe('Dear you')
      await rig.key(Keys.Enter)
      await rig.pass(400)
      expect([text(rig, 'leader'), text(rig, 'guest')]).toStrictEqual([null, null])
    })
  })

  await describe('the page “You” of somebody who plays along', async () => {
    await it('has the level they are on', async () => {
      const rig = await withBag({})
      await rig.key(Keys.P)
      await rig.pick('team')
      const details = () => rig.page()?.rows[1]?.details?.map((detail) => english(detail.text))
      expect(details()).toStrictEqual(['3/5, Level 1'])
      const { expToNext = 0 } = rig.hero(rig.leader, GUEST)?.get(StatsRuntimeComponent) ?? {}
      rig.leader.game.engine.mapEvents?.emit(EngineEvent.EXPERIENCE_GAINED, { playerId: GUEST, amount: expToNext })
      await rig.pass(500)
      const { hp, maxHp } = rig.hero(rig.leader, GUEST)?.get(StatsRuntimeComponent) ?? {}
      expect(details()).toStrictEqual([`${hp}/${maxHp}, Level 2`])
      // It goes through a door with them.
      await rig.leader.game.engine.loadMap('cave', NEXT_ROOM)
      await rig.pass(900)
      expect(details()?.[0].endsWith('Level 2')).toBe(true)
    })
  })
}
