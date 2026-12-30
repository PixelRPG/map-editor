/**
 * Skipping a scene where somebody plays along from another device: whoever began it, and
 * anybody where nobody did. Two whole engines with a line between them.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Engine as ExcaliburEngine, Keys } from 'excalibur'
import {
  AskStateComponent,
  ControlLockComponent,
  EventActionsComponent,
  GameSaveStateComponent,
  MenuStateComponent,
  SkipOfferComponent,
} from '../components/index.ts'
import { topMenuPage } from '../services/menu-state.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { inATalk, text, withMenu } from './guest-menu-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { say } from './talk-rig.ts'
import { GUEST, type TwoDevices } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

const LONG: ActionData = { id: 'w', type: 'wait', ms: 60_000 }
/** Longer than a scene goes on before it can be skipped, with the way over the line. */
const A_WHILE = 2200

type Word = { kind: string; payload: unknown }

/** Both devices with a key for Escape, and what the guest says about skipping. */
async function inAScene(start: (options: TwoDevices) => ReturnType<typeof withMenu>, options: TwoDevices = {}) {
  const words: Word[] = []
  let send: (word: Word) => void = () => {}
  const rig = await start({
    ...options,
    onLine: ({ guest }) => {
      send = guest.send.bind(guest) as typeof send
      guest.send = (word) => {
        words.push(word as Word)
        send(word as Word)
      }
    },
  })
  const { engine } = rig.leader.game
  const { excalibur } = engine as unknown as { excalibur: ExcaliburEngine }
  const heldThere = new Set<Keys>()
  Object.assign(excalibur.input, {
    keyboard: {
      isHeld: (key: Keys) => heldThere.has(key),
      wasPressed: (key: Keys) => heldThere.has(key),
      getKeys: () => [...heldThere],
    },
  })
  let skips = 0
  engine.events.on(EngineEvent.SKIP_REQUESTED, () => skips++)
  const lead = () => rig.leader.game.scene()
  return Object.assign(rig, {
    lead,
    skips: () => skips,
    asked: () => words.filter(({ kind }) => kind === 'play/skip'),
    async ask(payload: unknown) {
      send({ kind: 'play/skip', payload })
      await rig.pass(300)
    },
    number: () => (words.findLast(({ kind }) => kind === 'play/ready')?.payload as { scene: number }).scene,
    /** Whether the control is on the screen of the leader and of the guest. */
    offers: () => [lead(), rig.scene()].map((scene) => SessionState.get(scene, SkipOfferComponent) !== null),
    isPlayed: () => SessionState.get(lead(), ControlLockComponent) !== null,
    async escapeThere() {
      heldThere.add(Keys.Escape)
      await rig.pass(80)
      heldThere.clear()
      await rig.pass(80)
    },
    async escapeOnBoth() {
      heldThere.add(Keys.Escape)
      rig.held.add(Keys.Escape)
      await rig.pass(80)
      heldThere.clear()
      rig.held.clear()
      await rig.pass(80)
    },
    /** The list of the one thing there is begins again, by itself or by somebody. */
    beginNext(playerId?: string) {
      const thing = rig.leader.game.entities().find((entity) => entity.has(EventActionsComponent))
      engine.mapEvents?.emit(EngineEvent.TRIGGER_FIRED, {
        entityId: thing?.id ?? -1,
        by: playerId ? 'action-button' : 'auto',
        playerId,
      })
    },
    pageThere() {
      const menu = SessionState.get(lead(), MenuStateComponent)
      return menu && topMenuPage(menu).id
    },
  })
}

const theirs = (actions: readonly ActionData[]) => (options: TwoDevices) => inATalk(actions, options)
/** A list that has begun by itself. */
const nobodys = (actions: readonly ActionData[]) => (options: TwoDevices) =>
  withMenu({
    ...options,
    things: [
      {
        id: 'p',
        at: [2, 8],
        components: [
          { type: 'trigger', on: 'auto' },
          { type: 'actions', actions },
        ],
      },
    ],
  })

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('skipping a scene over a line', async () => {
    await it('is for the guest who began it, and not for whoever leads', async () => {
      const rig = await inAScene(theirs([LONG, say('Over')]))
      expect(rig.offers()).toStrictEqual([false, false])
      await rig.pass(A_WHILE)
      expect(rig.offers()).toStrictEqual([false, true])
      // Where it is not theirs the same key pauses.
      await rig.escapeThere()
      expect([rig.isPlayed(), rig.pageThere()]).toStrictEqual([true, 'pause'])
      rig.leader.game.engine.resumeRun()
      await rig.pass(400)
      await rig.key(Keys.Escape)
      await rig.pass(400)
      expect([rig.isPlayed(), rig.offers(), rig.menu(), rig.asked().length]).toStrictEqual([
        false,
        [false, false],
        null,
        1,
      ])
      // Nothing is left to skip, so now it is for the menu again.
      await rig.key(Keys.Escape)
      expect(rig.page()?.id).toBe('pause')
    })

    await it('leaves the same behind as looking at it', async () => {
      const scene: readonly ActionData[] = [
        say('One'),
        { id: 'f', type: 'set-flag', flag: 'seen', value: true },
        { id: 'g', type: 'give-item', itemId: 'apple', qty: 2 },
        { id: 'r', type: 'move-route', target: { kind: 'hero' }, steps: ['down', 'down', 'left'], throughWalls: true },
        { id: 'w', type: 'wait', ms: 1500 },
        say('Two'),
        { id: 'm', type: 'change-gold', amount: 5 },
      ] as unknown as ActionData[]
      const after = async (skips: boolean) => {
        const rig = await inAScene(theirs(scene))
        await rig.pass(A_WHILE)
        if (skips) await rig.key(Keys.Escape)
        else {
          for (let i = 0; i < 40 && rig.isPlayed(); i++) {
            text(rig, 'guest')
            await rig.key(Keys.Enter)
            await rig.pass(300)
          }
        }
        await rig.pass(800)
        expect([rig.isPlayed(), rig.skips()]).toStrictEqual([false, skips ? 1 : 0])
        const { world, players } = SessionState.get(rig.lead(), GameSaveStateComponent)?.record ?? {}
        expect(rig.at('guest')).toStrictEqual(rig.at('leader'))
        return { world, players, at: rig.at('leader') }
      }
      const watched = await after(false)
      expect([watched.players?.[GUEST]?.bag.apple, watched.players?.[GUEST]?.gold]).toStrictEqual([2, 5])
      expect(JSON.stringify(await after(true))).toBe(JSON.stringify(watched))
    })

    await it('is up to whoever leads when nothing comes from them for a while', async () => {
      const rig = await inAScene(theirs([LONG, say('Over')]))
      await rig.pass(A_WHILE)
      rig.line.cut(true)
      await rig.pass(1000)
      expect(rig.offers()[0]).toBe(false)
      await rig.pass(2600)
      expect(rig.offers()[0]).toBe(true)
      // They are back, and it is theirs again.
      rig.line.cut(false)
      await rig.pass(600)
      expect(rig.offers()).toStrictEqual([false, true])
      rig.line.cut(true)
      await rig.pass(3600)
      expect(rig.offers()[0]).toBe(true)
      await rig.escapeThere()
      expect([rig.isPlayed(), rig.pageThere()]).toStrictEqual([false, null])
    })

    await it('is for anybody where nobody began it, and counts once', async () => {
      const rig = await inAScene(nobodys([LONG, say('Over')]))
      await rig.pass(A_WHILE)
      expect(rig.offers()).toStrictEqual([true, true])
      await rig.key(Keys.Escape)
      await rig.pass(400)
      expect([rig.isPlayed(), rig.offers(), rig.skips()]).toStrictEqual([false, [false, false], 1])

      const other = await inAScene(nobodys([LONG, say('Over')]))
      await other.pass(A_WHILE)
      await other.escapeThere()
      await other.pass(400)
      expect([other.isPlayed(), other.offers(), other.asked()]).toStrictEqual([false, [false, false], []])
    })

    await it('counts once when both press in the same moment, and what comes next goes on', async () => {
      const rig = await inAScene(nobodys([LONG]), { weather: { delayMs: 400 } })
      await rig.pass(A_WHILE + 800)
      expect(rig.offers()).toStrictEqual([true, true])
      await rig.escapeOnBoth()
      expect([rig.isPlayed(), rig.skips(), rig.asked().length]).toStrictEqual([false, 1, 1])
      rig.beginNext()
      // The word of the guest comes into the middle of it.
      await rig.pass(A_WHILE + 800)
      expect([rig.isPlayed(), rig.skips(), rig.offers()]).toStrictEqual([true, 1, [true, true]])
    })

    await it('comes late, and once, when the line was silent for a moment', async () => {
      const rig = await inAScene(theirs([LONG]))
      await rig.pass(A_WHILE)
      rig.line.cut(true)
      await rig.key(Keys.Escape)
      await rig.pass(800)
      expect([rig.isPlayed(), rig.asked().length]).toStrictEqual([true, 1])
      rig.line.cut(false)
      await rig.pass(500)
      expect([rig.isPlayed(), rig.skips(), rig.asked().length]).toStrictEqual([false, 1, 1])
    })

    await it('is forgotten when whoever leads has skipped in the silence', async () => {
      const rig = await inAScene(theirs([LONG]))
      await rig.pass(A_WHILE)
      rig.line.cut(true)
      await rig.key(Keys.Escape)
      await rig.pass(3500)
      await rig.escapeThere()
      expect([rig.isPlayed(), rig.skips()]).toStrictEqual([false, 1])
      rig.beginNext()
      await rig.pass(A_WHILE)
      rig.line.cut(false)
      await rig.pass(1000)
      expect([rig.isPlayed(), rig.skips()]).toStrictEqual([true, 1])
    })

    await it('is not for a guest in the scene of whoever leads', async () => {
      const rig = await inAScene(theirs([LONG]))
      await rig.pass(A_WHILE)
      const turn = { scene: rig.number(), number: 1 }
      await rig.key(Keys.Escape)
      await rig.pass(400)
      expect(rig.skips()).toBe(1)
      // The next one is mine.
      rig.beginNext(ME)
      await rig.pass(A_WHILE)
      expect([rig.isPlayed(), rig.offers()]).toStrictEqual([true, [true, false]])
      for (const number of [1, 2, 3]) await rig.ask({ ...turn, number })
      expect([rig.isPlayed(), rig.skips()]).toStrictEqual([true, 1])
      await rig.key(Keys.Escape)
      expect([rig.page()?.id, rig.isPlayed()]).toStrictEqual(['pause', true])
    })

    await it('is not heard too late, in a pause, with a question open or without a meaning', async () => {
      const ask = {
        id: 'q',
        type: 'ask',
        prompt: 'Which?',
        options: [
          { id: 'a', label: 'A', actions: [] },
          { id: 'b', label: 'B', actions: [] },
        ],
      } as unknown as ActionData
      const rig = await inAScene(theirs([LONG, ask, LONG]))
      await rig.pass(A_WHILE)
      const scene = rig.number()
      const nonsense = [null, 3, {}, { scene }, { number: 1 }, { scene: scene - 1, number: 1 }, { scene, number: 2 }]
      for (const payload of nonsense) await rig.ask(payload)
      rig.leader.game.engine.pauseRun()
      await rig.ask({ scene, number: 1 })
      rig.leader.game.engine.resumeRun()
      expect([rig.isPlayed(), rig.skips()]).toStrictEqual([true, 0])
      await rig.ask({ scene, number: 1 })
      const isAsked = () => SessionState.get(rig.lead(), AskStateComponent) !== null
      expect([rig.skips(), isAsked()]).toStrictEqual([1, true])
      await rig.pass(A_WHILE)
      expect(rig.offers()).toStrictEqual([false, false])
      await rig.ask({ scene, number: 1 })
      expect([isAsked(), rig.isPlayed()]).toStrictEqual([true, true])
    })

    await it('is not for somebody who only watches', async () => {
      const rig = await inAScene(nobodys([LONG]), { players: 1 })
      await rig.pass(A_WHILE)
      expect(rig.offers()).toStrictEqual([true, false])
      await rig.ask({ scene: rig.number(), number: 1 })
      expect([rig.isPlayed(), rig.skips()]).toStrictEqual([true, 0])
    })

    await it('is asked for once, also while the answer is on its way', async () => {
      const rig = await inAScene(theirs([LONG]), { weather: { delayMs: 400 } })
      await rig.pass(A_WHILE + 800)
      expect(rig.offers()[1]).toBe(true)
      await rig.key(Keys.Escape)
      expect([rig.offers()[1], rig.isPlayed()]).toStrictEqual([false, true])
      // There is nothing to skip on this screen now, so the key is for the menu.
      await rig.key(Keys.Escape)
      expect([rig.asked().length, rig.page()?.id]).toStrictEqual([1, 'pause'])
      await rig.pass(1000)
      expect([rig.isPlayed(), rig.skips()]).toStrictEqual([false, 1])
    })

    await it('waits behind their own menu', async () => {
      const rig = await inAScene(theirs([LONG]))
      await rig.pass(A_WHILE)
      await rig.key(Keys.P)
      await rig.key(Keys.Escape)
      expect([rig.menu(), rig.isPlayed(), rig.asked()]).toStrictEqual([null, true, []])
      await rig.key(Keys.Escape)
      await rig.pass(400)
      expect(rig.isPlayed()).toBe(false)
    })
  })
}
