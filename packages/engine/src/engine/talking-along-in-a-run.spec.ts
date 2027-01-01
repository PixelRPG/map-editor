/** Somebody at another device reads on and answers in a talk of the run: two whole engines with a line between them. */

import { describe, expect, it } from '@gjsify/unit'
import {
  AskStateComponent,
  ControlLockComponent,
  DialogueStateComponent,
  MenuStateComponent,
  SitsOutComponent,
  TurnComponent,
} from '../components/index.ts'
import { REPLY_KIND, SCENE_KIND, type SceneWord } from '../play-line/messages.ts'
import { AWAY_MS } from '../play-line/run-leader.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { theyPaused } from '../services/menu-words.ts'
import { turnNumber } from '../services/whose-turn.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { say } from './talk-rig.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

const QUESTION: ActionData = {
  id: 'q',
  type: 'ask',
  prompt: 'Which one?',
  options: [
    { id: 'red', label: 'Red', actions: [say('Red it is')] },
    { id: 'blue', label: 'Blue', actions: [say('Blue it is')] },
  ],
}
const LONG = Array(40).fill('word').join(' ')

/** Somebody who does `actions`, and both heroes near them. */
async function talkOfTwo(
  actions: readonly ActionData[],
  { on = 'action-button', more = [], ...rest }: TwoDevices & { on?: 'action-button' | 'auto'; more?: unknown[] } = {},
) {
  const components = [{ type: 'trigger', on }, { type: 'actions', actions }, ...more]
  const words: SceneWord[] = []
  const rig = await playTwo({
    things: [{ id: 'olaf', at: [8, 5], components }],
    onLine: (line) =>
      line.guest.events.on('message', ({ kind, payload }) => {
        if (kind === SCENE_KIND) words.push(payload as SceneWord)
      }),
    ...rest,
  })
  type Side = 'leader' | 'guest'
  const scene = (at: Side) => rig[at].game.scene()
  const box = (at: Side) => SessionState.get(scene(at), DialogueStateComponent)
  const ask = (at: Side) => SessionState.get(scene(at), AskStateComponent)
  const lead = scene('leader')
  const world = { scene: lead, mapResource: lead.mapResource, events: lead.mapEvents }
  return {
    ...rig,
    get now() {
      return rig.now
    },
    ask,
    box,
    /** What stands there at each, all of it: the leader's first. */
    texts: () =>
      (['leader', 'guest'] as const).map((at) => {
        const open = box(at)
        if (open) open.revealed = Number.POSITIVE_INFINITY
        return open?.pages[open.page]?.join(' ') ?? null
      }),
    /** Whom each is told they wait for: the leader's first. */
    waitsFor: () => (['leader', 'guest'] as const).map((at) => box(at)?.waitsFor ?? null),
    turn: () => SessionState.get(lead, TurnComponent)?.playerId,
    numbers: () => [turnNumber(scene('leader')), turnNumber(scene('guest'))],
    isLocked: () => SessionState.get(lead, ControlLockComponent) !== null,
    async stand(playerId: string) {
      const hero = rig.hero(rig.leader, playerId)
      if (hero) arriveAt(world, hero, { tileX: 7, tileY: 5, facing: 'right' })
      await rig.pass(500)
    },
    async press(at: Side, wish: object = { actionHeld: true }, ms = 600) {
      rig[at].wish = wish
      await rig.pass(150)
      rig[at].wish = {}
      await rig.pass(ms)
    },
    /** Something over the line that no app of ours would say. */
    async lie(said: object) {
      rig.line.guest.send({ kind: REPLY_KIND, payload: { scene: words.at(-1)?.scene, ...said } })
      await rig.pass(400)
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a talk that somebody at another device begins', async () => {
    await it('is read on by the leader while they sit out', async () => {
      const rig = await talkOfTwo([say('Hello')])
      await rig.stand(GUEST)
      await rig.press('guest')
      expect([rig.texts(), rig.turn(), rig.numbers()]).toStrictEqual([['Hello', 'Hello'], GUEST, [2, 2]])
      rig.hero(rig.leader, GUEST)?.addComponent(new SitsOutComponent(8000))
      await rig.pass(300)
      expect(rig.numbers()).toStrictEqual([1, 1])
      await rig.press('leader')
      expect(rig.texts()[0]).toBe(null)
    })

    await it('is read on and answered by them, with their own keys, on both devices', async () => {
      const rig = await talkOfTwo([say('Hello'), QUESTION], { weather: { delayMs: 75, jitterMs: 20, loss: 0.1 } })
      await rig.stand(GUEST)
      await rig.press('guest')
      expect([rig.texts(), rig.turn(), rig.numbers()]).toStrictEqual([['Hello', 'Hello'], GUEST, [2, 2]])
      await rig.press('leader')
      expect(rig.texts()).toStrictEqual(['Hello', 'Hello'])
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual(['Which one?', 'Which one?'])
      await rig.press('leader', { moveY: 1 })
      await rig.press('leader')
      expect(rig.ask('leader')?.highlight).toBe(0)
      await rig.press('guest', { moveY: 1 })
      expect([rig.ask('leader')?.highlight, rig.ask('guest')?.highlight]).toStrictEqual([0, 1])
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual(['Blue it is', 'Blue it is'])
      await rig.press('guest')
      expect([rig.texts(), rig.isLocked()]).toStrictEqual([[null, null], false])
      // The press that ended it does not begin the next one.
      await rig.pass(500)
      expect(rig.texts()).toStrictEqual([null, null])
    })

    await it('says at each device who still reads or chooses, and only at the end of the last page', async () => {
      const rig = await talkOfTwo([say(LONG), QUESTION], { weather: { delayMs: 80 } })
      // Whoever reads waits for nobody, not even while their own answer is on its way.
      const toldTheReader = new Set<string | null>()
      rig.eachFrame(() => toldTheReader.add(rig.waitsFor()[1]))
      await rig.stand(GUEST)
      await rig.press('guest')
      const pages = rig.box('leader')?.pages.length ?? 0
      expect(pages).toBeGreaterThan(1)
      for (let page = 1; page < pages; page++) {
        rig.texts()
        await rig.press('leader')
        expect(rig.waitsFor()).toStrictEqual([null, null])
      }
      rig.texts()
      await rig.press('leader')
      expect(rig.waitsFor()).toStrictEqual(['Player 2 is still reading.', null])
      for (let page = 0; page < pages; page++) {
        rig.texts()
        await rig.press('guest')
      }
      expect(rig.texts()).toStrictEqual(['Which one?', 'Which one?'])
      await rig.press('leader')
      expect(rig.waitsFor()).toStrictEqual(['Player 2 is still choosing.', null])
      await rig.press('guest')
      expect([...toldTheReader]).toStrictEqual([null])
    })

    await it('says there, too, who it is, by the name they gave', async () => {
      const rig = await talkOfTwo([say('Hello')], { names: ['Mia', 'Ida'] })
      await rig.stand(ME)
      await rig.press('leader')
      expect([rig.texts(), rig.turn()]).toStrictEqual([['Hello', 'Hello'], ME])
      await rig.press('guest')
      expect(rig.waitsFor()).toStrictEqual([null, 'Mia is still reading.'])
      await rig.press('leader')
      await rig.stand(GUEST)
      await rig.press('guest')
      rig.texts()
      await rig.press('leader')
      expect(rig.waitsFor()).toStrictEqual(['Ida is still reading.', null])
      rig.leader.game.engine.pauseRun()
      await rig.pass()
      const menu = SessionState.get(rig.guest.game.scene(), MenuStateComponent)
      expect(menu && topMenuPage(menu).rows[0].label).toStrictEqual(theyPaused('Mia'))
    })

    await it('is told to whoever asks a device about its run: whose hero is meant there, and whose turn it is', async () => {
      const rig = await talkOfTwo([say('Hello')])
      await rig.stand(GUEST)
      const told = () =>
        [rig.leader, rig.guest].map(({ game }) => {
          const { hero, turn, playerTile } = game.engine.getRuntimeSnapshot() ?? {}
          return { hero, turn, playerTile }
        })
      expect(told()[1]).toStrictEqual({ hero: GUEST, turn: null, playerTile: { x: 7, y: 5 } })
      await rig.press('guest')
      expect(told().map(({ hero, turn }) => [hero, turn])).toStrictEqual([
        [ME, GUEST],
        [GUEST, GUEST],
      ])
    })

    await it('is over in a shop, too', async () => {
      const rig = await talkOfTwo([], { more: [{ type: 'shop', stock: [] }], hasEconomy: true })
      await rig.stand(GUEST)
      await rig.press('guest')
      expect(rig.texts().every((text) => text !== null)).toBe(true)
      await rig.press('leader')
      expect(rig.texts().every((text) => text !== null)).toBe(true)
      for (let i = 0; i < 8 && rig.isLocked(); i++) {
        rig.texts()
        await rig.press('guest')
      }
      expect([rig.texts(), rig.isLocked()]).toStrictEqual([[null, null], false])
    })

    await it('is read by each at their own pace', async () => {
      const rig = await talkOfTwo([say(LONG)])
      await rig.stand(GUEST)
      await rig.press('guest')
      rig.texts()
      await rig.press('guest')
      const last = (rig.box('guest')?.pages.length ?? 0) - 1
      expect(last).toBeGreaterThan(0)
      expect([rig.box('leader')?.page, rig.box('guest')?.page]).toStrictEqual([0, 1])
      for (let i = 0; i < last; i++) {
        rig.texts()
        await rig.press('guest')
      }
      expect(rig.texts()).toStrictEqual([null, null])
    })

    await it('shows the guest at once what comes after their own answer', async () => {
      const rig = await talkOfTwo([QUESTION], { isSmooth: true })
      await rig.stand(GUEST)
      await rig.press('guest')
      rig.texts()
      await rig.pass(100)
      const from = rig.now
      let tookMs: number | null = null
      rig.eachFrame(() => {
        if (rig.box('guest')?.hold === false) tookMs ??= rig.now - from
      })
      await rig.press('guest')
      // There, back and the 100 ms the picture is late, but not the half second others see the answer.
      expect(tookMs ?? 9999).toBeLessThan(330)
    })

    await it('hears what they answered while the leader stood still', async () => {
      const rig = await talkOfTwo([QUESTION])
      await rig.stand(GUEST)
      await rig.press('guest')
      rig.texts()
      rig.standStill(rig.leader, AWAY_MS + 1000)
      await rig.press('guest', { actionHeld: true }, AWAY_MS + 2000)
      expect([rig.texts(), rig.numbers()]).toStrictEqual([
        ['Red it is', 'Red it is'],
        [2, 2],
      ])
    })

    await it('has no page to wait in front of it because their own device stood still', async () => {
      const rig = await talkOfTwo([QUESTION])
      await rig.stand(GUEST)
      await rig.press('guest')
      rig.texts()
      const pages: unknown[] = []
      rig.eachFrame(() => pages.push(SessionState.get(rig.guest.game.scene(), MenuStateComponent)))
      rig.standStill(rig.guest, 4000)
      await rig.pass(5000)
      expect(pages.filter(Boolean).length).toBe(0)
    })

    await it('waits for them as long as they are there, and for nobody who is away', async () => {
      const rig = await talkOfTwo([say('Hello'), say('Bye'), say('Over')])
      await rig.stand(GUEST)
      await rig.press('guest')
      rig.line.cut(true)
      await rig.pass(AWAY_MS - 1000)
      await rig.press('leader')
      expect(rig.texts()[0]).toBe('Hello')
      await rig.pass(1000)
      expect(rig.numbers()[0]).toBe(undefined)
      await rig.press('leader')
      expect(rig.texts()[0]).toBe('Bye')
      rig.line.cut(false)
      await rig.pass(1000)
      expect([rig.texts(), rig.numbers()]).toStrictEqual([
        ['Bye', 'Bye'],
        [2, 2],
      ])
      await rig.press('leader')
      expect(rig.texts()[0]).toBe('Bye')
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual(['Over', 'Over'])
      rig.leave()
      await rig.pass(100)
      await rig.press('leader')
      expect([rig.texts()[0], rig.isLocked()]).toStrictEqual([null, false])
    })
  })

  await describe('a talk of somebody else', async () => {
    await it('is not read on by a guest, whatever their device says', async () => {
      const rig = await talkOfTwo([say('Hello'), QUESTION])
      await rig.stand(ME)
      await rig.press('leader')
      expect([rig.texts(), rig.numbers()]).toStrictEqual([
        ['Hello', 'Hello'],
        [1, 1],
      ])
      const number = rig.box('leader')?.number ?? 0
      await rig.press('guest')
      await rig.lie({ number })
      await rig.lie({ number, playerId: ME })
      expect(rig.texts()).toStrictEqual(['Hello', 'Hello'])
      await rig.press('leader')
      await rig.press('guest', { moveY: 1 })
      await rig.press('guest')
      await rig.lie({ number: number + 1, optionId: 'red', playerId: ME })
      expect([rig.texts(), rig.ask('guest')?.highlight]).toStrictEqual([['Which one?', 'Which one?'], 0])
      await rig.press('leader')
      expect(rig.texts()[0]).toBe('Red it is')
    })

    await it('that nobody began is read on by anybody', async () => {
      const rig = await talkOfTwo([say('Night falls'), say('Day breaks')], { on: 'auto' })
      expect([rig.texts(), rig.numbers()]).toStrictEqual([
        ['Night falls', 'Night falls'],
        [undefined, undefined],
      ])
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual(['Day breaks', 'Day breaks'])
      await rig.press('leader')
      expect(rig.texts()).toStrictEqual([null, null])
    })
  })

  await describe('a talk the leader has left through a door', async () => {
    await it('is not open for whoever comes in after it', async () => {
      const rig = await talkOfTwo([say('Night falls')], { on: 'auto' })
      rig.leave()
      await rig.leader.game.engine.loadMap('cave')
      rig.leader.game.engine.setRuntimeMode(true)
      await rig.pass(300)
      rig.leader.game.engine.together.lead(rig.line.host)
      rig.guest.game.engine.together.playAlong(rig.line.guest)
      await rig.pass(1500)
      expect(rig.guest.game.scene().mapResource.mapData.id).toBe('cave')
      expect(rig.texts()).toStrictEqual([null, null])
    })
  })

  await describe('the reply of a guest', async () => {
    await it('counts only for what is open now, in this scene and with an answer there is', async () => {
      const rig = await talkOfTwo([say('Hello'), QUESTION])
      await rig.stand(GUEST)
      await rig.press('guest')
      const number = rig.box('leader')?.number ?? 0
      await rig.lie({ number, scene: 1 })
      await rig.lie({ number: number + 1 })
      await rig.lie({ number, optionId: 'red' })
      for (const junk of [null, 7, 'x', [], {}]) rig.line.guest.send({ kind: REPLY_KIND, payload: junk })
      await rig.pass(300)
      expect(rig.texts()[0]).toBe('Hello')
      await rig.lie({ number })
      await rig.lie({ number })
      await rig.lie({ number: number + 1 })
      await rig.lie({ number: number + 1, optionId: 'green' })
      expect(rig.texts()[0]).toBe('Which one?')
      await rig.lie({ number: number + 1, optionId: 'blue' })
      expect(rig.texts()[0]).toBe('Blue it is')
    })

    await it('does nothing in a pause, and can be given after it', async () => {
      const rig = await talkOfTwo([say('Hello')])
      await rig.stand(GUEST)
      await rig.press('guest')
      rig.leader.game.engine.pauseRun()
      await rig.lie({ number: rig.box('leader')?.number ?? 0 })
      expect(rig.texts()[0]).toBe('Hello')
      rig.leader.game.engine.resumeRun()
      await rig.pass(500)
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual([null, null])
    })

    await it('is none of somebody who only looks on', async () => {
      const rig = await talkOfTwo([say('Night falls')], { on: 'auto', players: 1 })
      expect(rig.along.plays).toBe(null)
      expect(rig.texts()).toStrictEqual(['Night falls', 'Night falls'])
      await rig.press('guest')
      await rig.lie({ number: rig.box('leader')?.number ?? 0 })
      await rig.pass(300)
      expect(rig.texts()[0]).toBe('Night falls')
      expect(SessionState.get(rig.leader.game.scene(), DialogueStateComponent)?.hold).toBe(false)
      rig.leader.game.engine.mapEvents?.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
      await rig.pass(400)
      expect(rig.texts()).toStrictEqual([null, null])
    })
  })
}
