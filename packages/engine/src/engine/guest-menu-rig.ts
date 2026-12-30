/** The guest of `playTwo` at the keyboard, a gamepad and the screen of their own device, with a bag. */

import { type Buttons, type Engine as ExcaliburEngine, Keys, PointerType } from 'excalibur'
import { DialogueStateComponent, HudStateComponent, MenuStateComponent, PausedComponent } from '../components/index.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { HEALTH_SLOT } from '../systems/stats.system.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { EngineEvent } from '../types/index.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { say } from './talk-rig.ts'
import { GUEST, playTwo, type TwoDevices } from './two-devices-rig.ts'
import { tileOf } from './two-heroes-rig.ts'

export const ITEMS: readonly ItemDefinition[] = [
  { id: 'apple', name: 'Apple', use: { consumed: true, actions: [{ id: 'eat', type: 'heal', amount: 1 }] } },
  { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand' },
] as unknown as ItemDefinition[]
/** Longer than the longest frame of `playTwo`, or a press falls between two of them. */
const PRESS_MS = 80
export const NEXT_ROOM = { keepRuntimeMode: true, spawnOverride: { tileX: 9, tileY: 9, facing: 'right' } } as const

export const english = (text: LocalizedText | undefined): string =>
  typeof text === 'object' ? (text.en ?? '') : (text ?? '')

/** The guest at the keyboard and a gamepad of their own device. */
export async function withMenu(options: TwoDevices = {}) {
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
  const key = async (one: Keys, ms = PRESS_MS) => {
    held.add(one)
    await rig.pass(ms)
    held.delete(one)
    await rig.pass(PRESS_MS)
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
      await rig.pass(PRESS_MS)
      pads[0] = standInPad()
      await rig.pass(PRESS_MS)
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

export type GuestRig = Awaited<ReturnType<typeof withMenu>>

/** A talk of the guest's own: two texts of somebody they stand beside. */
export async function inATalk(actions: readonly ActionData[] = [say('Hello'), say('Bye')], options: TwoDevices = {}) {
  const olaf = {
    id: 'olaf',
    at: [8, 5] as const,
    components: [
      { type: 'trigger', on: 'action-button' },
      { type: 'actions', actions },
    ],
  }
  const rig = await withMenu({ ...options, things: [olaf] })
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

export const text = (rig: GuestRig, side: 'leader' | 'guest') => {
  const box = rig.box(side)
  if (box) box.revealed = Number.POSITIVE_INFINITY
  return box?.pages[box.page]?.join(' ') ?? null
}

/** A finger on the guest's screen, at the middle of what is there. */
export async function touch(
  rig: GuestRig,
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
) {
  const { pointers } = rig.excalibur.input
  const at = { x: x + width / 2, y: y + height / 2 }
  const event = { pointerId: 7, pointerType: PointerType.Touch, screenPos: at, nativeEvent: { timeStamp: 0 } }
  pointers.emit('down', event as never)
  await rig.pass(PRESS_MS)
  pointers.emit('up', event as never)
  await rig.pass(PRESS_MS)
}
