/** What was said while the map of somebody who plays along was still being built: two whole engines with a line between them. */

import { describe, expect, it } from '@gjsify/unit'
import { AskStateComponent, DialogueStateComponent, TurnComponent } from '../components/index.ts'
import { HANDS_KIND, type Hands } from '../play-line/hands.ts'
import type { LookOnStart } from '../play-line/onlooker.ts'
import { READY_KIND, REPLY_KIND } from '../play-line/messages.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { together } from './over-a-line-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { SECOND } from './seated-rig.ts'
import { say } from './talk-rig.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'

const QUESTION: ActionData = {
  id: 'q',
  type: 'ask',
  prompt: 'Which one?',
  options: [
    { id: 'red', label: 'Red', actions: [say('Red it is')] },
    { id: 'blue', label: 'Blue', actions: [say('Blue it is')] },
  ],
}

/** Sees a hero four tiles away, comes up to them and takes a heart. */
const FOE = {
  id: 'foe',
  at: [1, 1] as const,
  components: [
    { type: 'movement', tilesPerSec: 3 },
    { type: 'stats', maxHp: 1 },
    { type: 'hurtbox' },
    { type: 'hostile', behaviour: 'chase', aggroTiles: 4, contactDamage: 1, respawn: false, dropChance: 0 },
  ],
}
const NEAR_FOE = [3, 3] as const
const FAR_FROM_FOE = [9, 9] as const

type Late = 'says they are ready' | 'builds the map'

/** The leader is in a room that begins with `actions`, and the device of the guest `late`, until it is asked to go on. */
async function beginning(
  actions: readonly ActionData[],
  late: Late,
  { on = 'auto', things = [], ...rest }: TwoDevices & { on?: 'auto' | 'action-button' } = {},
) {
  const held: (() => void)[] = []
  let isLate = true
  const wait = () => new Promise<void>((resolve) => (isLate ? held.push(resolve) : resolve()))
  const replies: unknown[] = []
  let [presses, swings] = [0, 0]
  const components = [
    { type: 'trigger', on },
    { type: 'actions', actions },
  ]
  const rig = await playTwo({
    things: [{ id: 'olaf', at: [8, 5], components }, ...things],
    onLine: ({ guest }) => {
      const { send, sendFast } = guest
      Object.assign(guest, {
        send: (message: Parameters<typeof send>[0]) => {
          if (message.kind === REPLY_KIND) replies.push(message.payload)
          if (message.kind === READY_KIND && late === 'says they are ready') void wait().then(() => send(message))
          else send(message)
        },
        sendFast: (message: Parameters<typeof sendFast>[0]) => {
          if (message.kind === HANDS_KIND) {
            const { action, attack } = message.payload as Hands
            ;[presses, swings] = [action.count, attack.count]
          }
          sendFast(message)
        },
      })
    },
    onOpened: ({ engine }, isLeader) => {
      if (isLeader || late !== 'builds the map') return
      const { loader } = engine as unknown as { loader: { lookOn(start: LookOnStart): Promise<void> } }
      const lookOn = loader.lookOn.bind(loader)
      loader.lookOn = async (start) => {
        await wait()
        await lookOn(start)
      }
    },
    ...rest,
  })
  const sides = ['leader', 'guest'] as const
  const scene = (at: (typeof sides)[number]) => rig[at].game.scene()
  const box = (at: (typeof sides)[number]) => SessionState.get(scene(at), DialogueStateComponent)
  const texts = () =>
    sides.map((at) => {
      const open = box(at)
      if (open) open.revealed = Number.POSITIVE_INFINITY
      return open?.pages[open.page]?.join(' ') ?? null
    })
  const press = async (at: (typeof sides)[number], ms = 600) => {
    texts()
    rig[at].wish = { actionHeld: true }
    await rig.pass(150)
    rig[at].wish = {}
    await rig.pass(ms)
  }
  return {
    ...rig,
    box,
    texts,
    press,
    replies,
    presses: () => presses,
    swings: () => swings,
    isAsked: () => SessionState.get(scene('guest'), AskStateComponent) !== null,
    lead: () => scene('leader'),
    /** The guest stands there, whatever brought them. */
    async stands([tileX, tileY]: readonly [number, number], ms = 300) {
      const hero = rig.hero(rig.leader, GUEST)
      const world = {
        scene: scene('leader'),
        mapResource: scene('leader').mapResource,
        events: scene('leader').mapEvents,
      }
      if (hero) arriveAt(world, hero, { tileX, tileY, facing: 'right' })
      await rig.pass(ms)
    },
    beat: () =>
      scene('leader').mapEvents.emit(EngineEvent.DAMAGE_DEALT, {
        target: { placementId: 'foe' },
        source: { playerId: GUEST },
        amount: 9,
      }),
    /** Their device gets on with it. */
    async getsOn(ms = 500) {
      isLate = false
      for (const go of held.splice(0)) go()
      await rig.pass(ms)
    },
    /** What the guest reads, one press after the other, until nothing is open there. */
    async readsAll() {
      const read: (string | null)[] = []
      for (let i = 0; i < 8 && box('guest'); i++) {
        read.push(texts()[1])
        await press('guest')
      }
      return read
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('What the leader has read before the map of a guest was there', async () => {
    for (const late of ['says they are ready', 'builds the map'] as const) {
      await it(`is read by them in its order, and nobody waits: who ${late} late`, async () => {
        const rig = await beginning([say('One'), say('Two'), say('Three')], late)
        await rig.press('leader')
        await rig.press('leader')
        expect(rig.texts()).toStrictEqual(['Three', null])
        await rig.getsOn()
        expect(rig.texts()).toStrictEqual(['Three', 'One'])
        await rig.press('guest')
        expect(rig.texts()).toStrictEqual(['Three', 'Two'])
        // The leader goes on, and does not take their text away.
        await rig.press('leader')
        expect(rig.texts()).toStrictEqual([null, 'Two'])
        expect(rig.replies).toStrictEqual([])
        expect(await rig.readsAll()).toStrictEqual(['Two', 'Three'])
        expect([rig.texts(), rig.replies]).toStrictEqual([[null, null], []])
      })

      await it(`does not ask again what was answered: who ${late} late`, async () => {
        const rig = await beginning([say('One'), QUESTION, say('Two')], late)
        for (let i = 0; i < 4; i++) await rig.press('leader')
        expect(rig.texts()).toStrictEqual([null, null])
        let wasAsked = false
        rig.eachFrame(() => {
          wasAsked ||= rig.isAsked()
        })
        await rig.getsOn()
        expect(await rig.readsAll()).toStrictEqual(['One', 'Red it is', 'Two'])
        expect([wasAsked, rig.replies]).toStrictEqual([false, []])
      })
    }

    await it('is joined by what is open now, which they read on with everybody', async () => {
      const rig = await beginning([say('One'), say('Two'), say('Three')], 'says they are ready')
      await rig.press('leader')
      await rig.getsOn()
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual(['Two', 'Two'])
      // Nobody began it, so anybody may.
      await rig.press('guest')
      expect([rig.texts(), rig.replies.length]).toStrictEqual([['Three', 'Three'], 1])
      await rig.press('leader')
      expect(rig.texts()).toStrictEqual([null, null])
    })

    await it('stays until they have read it when it is closed soon after their map is there', async () => {
      const rig = await beginning([say('One')], 'says they are ready')
      await rig.getsOn(300)
      expect(rig.texts()[1]).toBe('One')
      rig.lead().mapEvents.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
      await rig.pass(1000)
      expect(rig.texts()).toStrictEqual([null, 'One'])
      expect(await rig.readsAll()).toStrictEqual(['One'])
    })

    await it('takes the press that reads it, and lets them go on with the next', async () => {
      const rig = await beginning([say('Hello')], 'says they are ready', { on: 'action-button' })
      const lead = rig.lead()
      for (const text of ['One', 'Two']) {
        lead.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text })
        await rig.pass(100)
        lead.mapEvents.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
        await rig.pass(100)
      }
      await rig.getsOn()
      await rig.stands([7, 5], 500)
      const before = rig.presses()
      expect(await rig.readsAll()).toStrictEqual(['One', 'Two'])
      expect([rig.texts(), rig.presses() - before]).toStrictEqual([[null, null], 0])
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual(['Hello', 'Hello'])
    })

    await it('lets them walk and swing while they read', async () => {
      const rig = await beginning([say('One')], 'says they are ready')
      await rig.press('leader')
      await rig.getsOn()
      await rig.stands(FAR_FROM_FOE)
      rig.guest.wish = { moveX: -1 }
      await rig.pass(500)
      rig.guest.wish = { attackHeld: true }
      await rig.pass(300)
      rig.guest.wish = {}
      const [there, here] = [rig.tiles(rig.leader)[1], rig.tiles(rig.guest)[1]]
      expect([rig.texts()[1], Number(there?.[0]) < 8, here, rig.swings()]).toStrictEqual(['One', true, there, 1])
    })

    await it('waits until nobody is near who fights them', async () => {
      const rig = await beginning([say('One')], 'says they are ready', { things: [FOE] })
      await rig.press('leader')
      await rig.stands(NEAR_FOE, 0)
      await rig.getsOn(1500)
      expect(rig.texts()).toStrictEqual([null, null])
      rig.beat()
      await rig.pass(3000)
      expect(await rig.readsAll()).toStrictEqual(['One'])
    })

    await it('makes room for a fight, and comes again when it is calm', async () => {
      const rig = await beginning([say('One'), say('Two')], 'says they are ready', { things: [FOE] })
      await rig.press('leader')
      await rig.press('leader')
      await rig.stands(FAR_FROM_FOE)
      await rig.getsOn()
      await rig.press('guest')
      expect(rig.texts()).toStrictEqual([null, 'Two'])
      await rig.stands(NEAR_FOE)
      expect(rig.texts()).toStrictEqual([null, null])
      // The button is for the fight again.
      const before = rig.presses()
      await rig.press('guest')
      expect(rig.presses() - before).toBe(1)
      await rig.stands(FAR_FROM_FOE)
      expect(rig.texts()).toStrictEqual([null, null])
      await rig.pass(2000)
      expect(await rig.readsAll()).toStrictEqual(['Two'])
    })

    await it('makes room when something hurts them that nobody sees coming', async () => {
      const rig = await beginning([say('One')], 'says they are ready')
      await rig.press('leader')
      await rig.getsOn()
      expect(rig.texts()[1]).toBe('One')
      rig.lead().mapEvents.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId: GUEST }, amount: 1 })
      await rig.pass(300)
      expect(rig.texts()[1]).toBe(null)
      await rig.pass(2500)
      expect(await rig.readsAll()).toStrictEqual(['One'])
    })

    await it('is gone with the run', async () => {
      const rig = await beginning([say('One'), say('Two')], 'says they are ready')
      await rig.press('leader')
      await rig.press('leader')
      await rig.getsOn()
      expect(rig.texts()).toStrictEqual([null, 'One'])
      rig.lead().mapEvents.emit(EngineEvent.GAME_OVER, {})
      await rig.pass(600)
      expect(rig.texts()).toStrictEqual([null, null])
    })

    await it('comes after what waits for them', async () => {
      const rig = await beginning([say('One'), say('Two')], 'says they are ready')
      await rig.press('leader')
      await rig.press('leader')
      await rig.getsOn()
      expect(rig.texts()).toStrictEqual([null, 'One'])
      const lead = rig.lead()
      SessionState.set(lead, new TurnComponent(GUEST))
      lead.mapEvents.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'For you', number: 50 })
      await rig.pass(600)
      expect(rig.texts()).toStrictEqual(['For you', 'For you'])
      await rig.press('guest')
      expect(rig.replies).toHaveLength(1)
      SessionState.unset(lead, TurnComponent)
      await rig.pass(400)
      expect(await rig.readsAll()).toStrictEqual(['One', 'Two'])
    })
  })

  await describe('What is said on a map a guest has just gone to', async () => {
    await it('is read by them when they have built it, and is gone with the next run', async () => {
      const rig = await together(1)
      const [one] = rig.devices
      const { guest } = one.line
      const { send } = guest
      const held: Parameters<typeof send>[0][] = []
      Object.assign(guest, {
        send: (message: Parameters<typeof send>[0]) =>
          message.kind === READY_KIND ? void held.push(message) : send(message),
      })
      await rig.go(SECOND)
      for (const text of ['Drip', 'Drop']) {
        rig.say(rig.cave(), text)
        await rig.pass(100)
        rig.cave().mapEvents.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
        await rig.pass(100)
      }
      Object.assign(guest, { send })
      for (const message of held) guest.send(message)
      await rig.pass()
      expect([one.texts, one.isTextOpen()]).toStrictEqual([['Drip'], true])
      await rig.leader.engine.loadMap('room')
      rig.engine.setRuntimeMode(true)
      await rig.pass(1000)
      expect([one.texts, one.isTextOpen()]).toStrictEqual([['Drip'], false])
      expect(one.sees()[1]).toStrictEqual(rig.sees()[1])
    })

    await it('is not told to whoever only looks on', async () => {
      const rig = await together(0)
      const coming = rig.comes({}, false)
      rig.say(rig.leader.scene(), 'Drip')
      rig.leader.scene().mapEvents.emit(EngineEvent.DIALOGUE_DISMISS_REQUESTED, {})
      const one = await coming
      await rig.pass()
      expect([one.texts, one.isTextOpen()]).toStrictEqual([[], false])
    })
  })
}
