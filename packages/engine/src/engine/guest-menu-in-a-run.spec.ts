/**
 * The menu of somebody who plays along from another device: the run goes on behind it, and
 * nothing they press there lands in the game. Two whole engines with a line between them.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Buttons, type Engine as ExcaliburEngine, Keys, PointerType } from 'excalibur'
import {
  DialogueStateComponent,
  GameOverStateComponent,
  HudStateComponent,
  MenuInputComponent,
  MenuStateComponent,
  PausedComponent,
  SitsOutComponent,
  StatsRuntimeComponent,
} from '../components/index.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { noteTouch, sceneTouchLayout } from '../services/scene-touch.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { EngineEvent } from '../types/index.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { say } from './talk-rig.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

const ITEMS: readonly ItemDefinition[] = [
  { id: 'apple', name: 'Apple', use: { consumed: true, actions: [{ id: 'eat', type: 'heal', amount: 1 }] } },
  { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand' },
] as unknown as ItemDefinition[]
const NEXT_ROOM = { keepRuntimeMode: true, spawnOverride: { tileX: 9, tileY: 9, facing: 'right' } } as const

const english = (text: LocalizedText | undefined): string => (typeof text === 'object' ? (text.en ?? '') : (text ?? ''))

/** The guest at the keyboard and a gamepad of their own device. */
async function withMenu(options: TwoDevices = {}) {
  const rig = await playTwo({ items: ITEMS, hasEconomy: true, ...options })
  const { engine } = rig.guest.game
  engine.setCanQuit(true)
  const held = new Set<Keys>()
  const pads = [standInPad()]
  const { excalibur } = engine as unknown as { excalibur: ExcaliburEngine }
  Object.assign(excalibur.input, {
    keyboard: {
      isHeld: (key: Keys) => held.has(key),
      wasPressed: (key: Keys) => held.has(key),
      getKeys: () => [...held],
    },
  })
  watchGamepads(excalibur, () => pads)
  const scene = () => rig.guest.game.scene()
  const menu = () => SessionState.get(scene(), MenuStateComponent)
  const page = () => {
    const open = menu()
    return open && topMenuPage(open)
  }
  const key = async (one: Keys, ms = 60) => {
    held.add(one)
    await rig.pass(ms)
    held.delete(one)
    await rig.pass(60)
  }
  return {
    ...rig,
    get now() {
      return rig.now
    },
    held,
    excalibur,
    scene,
    menu,
    page,
    key,
    async button(one: Buttons) {
      pads[0] = standInPad([one])
      await rig.pass(60)
      pads[0] = standInPad()
      await rig.pass(60)
    },
    rows: () => page()?.rows.map(({ id }) => id) ?? [],
    labels: () => page()?.rows.map(({ label }) => english(label)) ?? [],
    async pick(row: string) {
      for (let i = 0; i < 20 && page()?.rows[page()?.cursor ?? 0]?.id !== row; i++) await key(Keys.Down)
      if (page()?.rows[page()?.cursor ?? 0]?.id !== row) throw new Error(`${row} is not on ${page()?.id}`)
      await key(Keys.Enter)
    },
    isPaused: () => SessionState.get(scene(), PausedComponent) !== null,
    at: (side: 'leader' | 'guest', playerId = GUEST) => {
      const hero = rig.hero(rig[side], playerId)
      return hero && tileOf(hero)
    },
    hurt: (playerId: string, amount = 1) =>
      rig.leader.game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: { playerId }, amount }),
    /** The hearts of the guest on their own screen. */
    hearts() {
      const value = SessionState.get(scene(), HudStateComponent)?.values.get(HEALTH_SLOT)
      return typeof value === 'object' && 'rows' in value ? value.rows.find(({ number }) => number === 2) : undefined
    },
    box: (side: 'leader' | 'guest') => SessionState.get(rig[side].game.scene(), DialogueStateComponent),
  }
}

type Rig = Awaited<ReturnType<typeof withMenu>>

/** A talk of the guest's own: two texts of somebody they stand beside. */
async function inATalk(actions: readonly ActionData[] = [say('Hello'), say('Bye')]) {
  const olaf = {
    id: 'olaf',
    at: [8, 5] as const,
    components: [
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions },
    ],
  }
  const rig = await withMenu({ things: [olaf] })
  const lead = rig.leader.game.scene()
  const hero = rig.hero(rig.leader, GUEST)
  if (hero)
    arriveAt({ scene: lead, mapResource: lead.mapResource, events: lead.mapEvents }, hero, {
      tileX: 7,
      tileY: 5,
      facing: 'right',
    })
  await rig.pass(500)
  await rig.key(Keys.Enter)
  await rig.pass(500)
  return rig
}

const text = (rig: Rig, side: 'leader' | 'guest') => {
  const box = rig.box(side)
  if (box) box.revealed = Number.POSITIVE_INFINITY
  return box?.pages[box.page]?.join(' ') ?? null
}

/** A finger on the guest's screen, at the middle of what is there. */
async function touch(rig: Rig, { x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  const { pointers } = rig.excalibur.input
  const at = { x: x + width / 2, y: y + height / 2 }
  const event = { pointerId: 7, pointerType: PointerType.Touch, screenPos: at, nativeEvent: { timeStamp: 0 } }
  pointers.emit('down', event as never)
  await rig.pass(60)
  pointers.emit('up', event as never)
  await rig.pass(60)
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the menu of somebody who plays along', async () => {
    await it('stops nobody: the others go on, one sees it, and one’s own hero stands', async () => {
      const rig = await withMenu()
      rig.held.add(Keys.Right)
      await rig.pass(300)
      rig.held.add(Keys.P)
      await rig.pass(60)
      expect(rig.page()?.id).toBe('pause')
      expect([english(rig.page()?.title), rig.isPaused()]).toStrictEqual(['Menu', false])
      await rig.pass(400)
      const [there, here] = [rig.at('leader'), rig.at('guest')]
      rig.leader.wish = { moveX: 0, moveY: 1 }
      const before = rig.at('guest', ME)
      // Those keys are for the page.
      await rig.key(Keys.Left, 400)
      await rig.key(Keys.Up, 400)
      rig.leader.wish = {}
      expect([rig.at('leader'), rig.at('guest')]).toStrictEqual([there, here])
      expect((rig.at('guest', ME)?.[1] ?? 0) - (before?.[1] ?? 0)).toBeGreaterThan(2)
      expect(SessionState.get(rig.leader.game.scene(), PausedComponent)).toBe(null)
      expect(rig.hero(rig.leader, GUEST)).not.toBe(null)
      // What was down when it opened means nothing on its pages either.
      expect(rig.page()?.id).toBe('pause')
    })

    await it('has what is theirs in it, and nothing that is up to whoever leads', async () => {
      const rig = await withMenu()
      await rig.key(Keys.P)
      expect(rig.rows()).toStrictEqual(['continue', 'bag', 'team', 'options', 'keys', 'quit'])
      await rig.key(Keys.P)
      expect(rig.menu()).toBe(null)
    })

    await it('opens and closes by every device, page by page', async () => {
      const rig = await withMenu()
      await rig.key(Keys.Escape)
      await rig.pick('options')
      expect(rig.page()?.id).toBe('options')
      await rig.key(Keys.Escape)
      expect(rig.page()?.id).toBe('pause')
      await rig.key(Keys.Escape)
      expect(rig.menu()).toBe(null)
      await rig.button(Buttons.Start)
      await rig.button(Buttons.DpadDown)
      await rig.button(Buttons.Face1)
      expect(rig.page()?.id).toBe('bag')
      await rig.button(Buttons.Start)
      expect(rig.menu()).toBe(null)

      noteTouch(rig.excalibur)
      await rig.pass(60)
      const pause = sceneTouchLayout(rig.scene())?.pause
      if (!pause) throw new Error('no button for a finger')
      await touch(rig, pause)
      expect(rig.page()?.id).toBe('pause')
      expect(sceneTouchLayout(rig.scene())).toBe(null)
    })

    await it('keeps every press from the text that is open, which waits for them', async () => {
      const rig = await inATalk()
      expect([text(rig, 'leader'), text(rig, 'guest')]).toStrictEqual(['Hello', 'Hello'])
      await rig.key(Keys.P)
      await rig.pick('bag')
      // Beside the window, where a tap would read on.
      await touch(rig, { x: 2, y: 300, width: 2, height: 2 })
      await rig.pick('back')
      rig.leader.wish = { actionHeld: true }
      await rig.pass(4000)
      rig.leader.wish = {}
      expect([text(rig, 'leader'), text(rig, 'guest')]).toStrictEqual(['Hello', 'Hello'])
      await rig.pick('continue')
      await rig.pass(500)
      expect([rig.menu(), text(rig, 'leader')]).toStrictEqual([null, 'Hello'])
      await rig.key(Keys.Enter)
      await rig.pass(500)
      expect([text(rig, 'leader'), text(rig, 'guest')]).toStrictEqual(['Bye', 'Bye'])
    })

    await it('shows what is lost and found while it is open', async () => {
      const rig = await withMenu()
      await rig.key(Keys.P)
      await rig.pick('bag')
      expect(rig.labels()).toStrictEqual(['Back', '0 coins', 'Your bag is empty.'])
      const { engine } = rig.leader.game
      engine.setBagItem(GUEST, 'apple', 2)
      engine.setBagItem(GUEST, 'sword', 1)
      await rig.pass(500)
      expect(rig.labels()).toStrictEqual(['Back', '0 coins', 'Apple ×2', 'Sword'])
      // To be read only.
      expect(rig.page()?.rows.map(({ kind }) => kind)).toStrictEqual([undefined, 'text', 'text', 'text'])
      expect(rig.page()?.of).toStrictEqual({ playerId: GUEST, number: 2 })
    })

    await it('stays open when they are hit, and the hearts blink, which the hero under it cannot say', async () => {
      const rig = await withMenu()
      const hits: number[] = []
      rig.guest.game.engine.events.on(EngineEvent.DAMAGE_DEALT, () => hits.push(rig.now))
      const faint: boolean[] = []
      rig.eachFrame(() => faint.push(rig.hearts()?.isFaint === true))
      rig.hurt(GUEST)
      await rig.pass(1500)
      expect([hits.length, faint.includes(true)]).toStrictEqual([1, false])
      await rig.pass(1500)
      await rig.key(Keys.P)
      await rig.pick('team')
      const details = () => rig.page()?.rows[1]?.details?.map(({ text }) => english(text))
      expect(details()).toStrictEqual(['4/5'])
      faint.length = 0
      rig.hurt(GUEST)
      await rig.pass(600)
      expect([rig.page()?.id, details(), hits.length]).toStrictEqual(['team', ['3/5'], 2])
      // On and off again, more than once.
      const turns = faint.filter((is, i) => i > 0 && is !== faint[i - 1]).length
      expect(turns).toBeGreaterThan(2)
      expect(rig.hearts()).toMatchObject({ filled: 3, total: 5 })
    })

    await it('stays open when they sit out and come back', async () => {
      const rig = await withMenu({ getsUp: false })
      await rig.key(Keys.P)
      await rig.pick('team')
      rig.hurt(GUEST, 9)
      await rig.pass(600)
      expect(rig.hero(rig.guest, GUEST)?.has(SitsOutComponent)).toBe(true)
      expect(rig.page()?.id).toBe('team')
      const rest = rig.hero(rig.leader, GUEST)?.get(SitsOutComponent)
      if (rest) rest.leftMs = 1
      await rig.pass(600)
      expect(rig.hero(rig.guest, GUEST)?.has(SitsOutComponent)).toBe(false)
      expect(rig.page()?.id).toBe('team')
      expect(rig.hero(rig.guest, GUEST)?.get(StatsRuntimeComponent)?.hp).toBe(3)
    })

    await it('goes through a door with them, on the same page and row', async () => {
      const rig = await withMenu()
      await rig.key(Keys.P)
      await rig.key(Keys.Down)
      // Down all the way: on the other side it is no new press.
      rig.held.add(Keys.Down)
      await rig.pass(60)
      expect(rig.page()?.cursor).toBe(2)
      await rig.leader.game.engine.loadMap('cave', NEXT_ROOM)
      await rig.pass(900)
      expect(rig.guest.game.engine.currentMapId).toBe('cave')
      expect([rig.page()?.id, rig.page()?.cursor, rig.isPaused()]).toStrictEqual(['pause', 2, false])
      rig.held.clear()
      await rig.pass(100)
      await rig.key(Keys.Enter)
      await rig.leader.game.engine.loadMap('room', NEXT_ROOM)
      await rig.pass(900)
      expect([rig.guest.game.engine.currentMapId, rig.page()?.id]).toStrictEqual(['room', 'team'])
      await rig.key(Keys.Escape)
      expect([rig.page()?.id, rig.page()?.cursor]).toStrictEqual(['pause', 2])
      await rig.key(Keys.Escape)
      const from = rig.at('guest')?.[1] ?? 0
      rig.held.add(Keys.Down)
      await rig.pass(500)
      expect(rig.at('guest')?.[1]).toBeGreaterThan(from)
    })

    await it('opens in a pause of the leader’s too, which stays one behind it', async () => {
      const rig = await withMenu()
      const { engine } = rig.leader.game
      engine.pauseRun()
      await rig.pass(400)
      expect([rig.page()?.id, rig.rows()]).toStrictEqual(['looks-on-pause', ['text-0', 'menu']])
      await rig.pass(900)
      const input = SessionState.get(rig.scene(), MenuInputComponent)
      if (input) input.hearsKeysFrom = 0
      await rig.key(Keys.Enter)
      expect([rig.page()?.id, rig.isPaused()]).toStrictEqual(['pause', true])
      await rig.pick('bag')
      await rig.key(Keys.P)
      expect([rig.page()?.id, rig.isPaused()]).toStrictEqual(['looks-on-pause', true])
      await rig.key(Keys.P)
      expect(rig.page()?.id).toBe('pause')
      engine.resumeRun()
      await rig.pass(400)
      expect([rig.page()?.id, rig.isPaused()]).toStrictEqual(['pause', false])
      engine.pauseRun()
      await rig.pass(400)
      expect([rig.page()?.id, rig.isPaused()]).toStrictEqual(['pause', true])
      engine.resumeRun()
      await rig.key(Keys.P)
      await rig.pass(400)
      expect([rig.menu(), rig.isPaused()]).toStrictEqual([null, false])
    })

    await it('makes room for a game that is lost', async () => {
      const rig = await withMenu({ getsUp: false })
      await rig.key(Keys.P)
      for (const playerId of [ME, GUEST]) rig.hurt(playerId, 9)
      await rig.pass(3000)
      expect(SessionState.get(rig.scene(), GameOverStateComponent)).not.toBe(null)
      expect(rig.page()?.id).toBe('looks-on-over')
      await rig.key(Keys.P)
      expect(rig.page()?.id).toBe('looks-on-over')
    })

    await it('makes room for the title of whoever leads', async () => {
      const rig = await withMenu()
      await rig.key(Keys.P)
      await rig.leader.game.engine.openGame()
      await rig.pass(900)
      expect(rig.page()?.id).toBe('looks-on-title')
      await rig.key(Keys.P)
      expect(rig.page()?.id).toBe('looks-on-title')
    })

    await it('asks once before they stop, and says what becomes of their things', async () => {
      const rig = await withMenu()
      let quits = 0
      rig.guest.game.engine.events.on(EngineEvent.QUIT_REQUESTED, () => quits++)
      await rig.key(Keys.P)
      await rig.pick('quit')
      expect([english(rig.page()?.title), rig.rows()]).toStrictEqual([
        'Stop playing along?',
        ['things', 'quit', 'keep-playing'],
      ])
      await rig.key(Keys.Enter)
      expect([rig.menu(), quits]).toStrictEqual([null, 0])
      await rig.key(Keys.P)
      await rig.pick('quit')
      await rig.pick('quit')
      expect(quits).toBe(1)
    })

    await it('is what a host opens when they look away, and the run goes on', async () => {
      const rig = await withMenu()
      const { engine } = rig.guest.game
      expect([engine.pauseRun(), engine.pauseRun()]).toStrictEqual([true, false])
      await rig.pass(100)
      expect([rig.page()?.id, rig.isPaused()]).toStrictEqual(['pause', false])
      expect(engine.resumeRun()).toBe(true)
      expect(rig.menu()).toBe(null)
    })

    await it('has only what concerns the device for somebody who plays nobody', async () => {
      const rig = await withMenu({ players: 1 })
      expect(rig.along.plays).toBe(null)
      noteTouch(rig.excalibur)
      await rig.pass(60)
      const { stick, buttons, pause } = sceneTouchLayout(rig.scene()) ?? {}
      expect([stick, buttons, pause !== undefined]).toStrictEqual([null, [], true])
      await rig.key(Keys.P)
      // No keys: they use a finger.
      expect(rig.rows()).toStrictEqual(['continue', 'options', 'quit'])
      await rig.pick('quit')
      expect([english(rig.page()?.title), rig.rows()]).toStrictEqual(['Stop watching?', ['quit', 'keep-playing']])
    })

    await it('leaves the pause of whoever leads as it was', async () => {
      const rig = await withMenu()
      const scene = rig.leader.game.scene()
      rig.leader.game.engine.pauseRun()
      await rig.pass(100)
      const open = SessionState.get(scene, MenuStateComponent)
      expect([open?.isOverRun, SessionState.get(scene, PausedComponent)?.byPlayer]).toStrictEqual([false, true])
      expect(english(open?.stack[0].title)).toBe('Paused')
    })
  })
}
