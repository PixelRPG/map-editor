/** A played game for several, worked by the hands of people: stand-ins for keyboard and gamepads, and every page on the way. */

import { type Actor, Buttons, Keys } from 'excalibur'
import {
  HudStateComponent,
  MenuHandComponent,
  MenuInputComponent,
  MenuStateComponent,
  PlayerComponent,
  TouchInputComponent,
} from '../components/index.ts'
import { watchGamepads } from '../services/gamepads.ts'
import { noteClick, noteFinger, noteKeyboard } from '../services/keyboard-seen.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { noteTouchscreen } from '../services/scene-touch.ts'
import { applyGameSystemsSet } from '../sync/project-operations.ts'
import { MenuSystem, UNASKED_SETTLE_MS } from '../systems/menu.system.ts'
import { OtherDevicesSystem } from '../systems/other-devices.system.ts'
import { PLAYER_NEWS_SLOT } from '../systems/player-news.system.ts'
import { EngineEvent } from '../types/index.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { standInPad } from '../utils/gamepad.fixture.ts'
import type { SeatSource } from '../utils/seats.ts'
import { SessionState } from '../utils/session-state.ts'
import type { ProjectLoader } from './project-loader.ts'
import { type Field, field } from './two-heroes-rig.ts'

/** A hand on the keyboard, or on the gamepad at that place. */
export type On = 'keys' | number
export const KEY_OF = { up: Keys.Up, down: Keys.Down, ok: Keys.Enter, back: Keys.Escape, pause: Keys.P } as const
const BUTTON_OF = {
  up: Buttons.DpadUp,
  down: Buttons.DpadDown,
  ok: Buttons.Face1,
  back: Buttons.Face2,
  pause: Buttons.Start,
} as const
type Deed = keyof typeof KEY_OF

type Opened = Awaited<ReturnType<typeof field>>

const english = (text: LocalizedText | undefined): string => (typeof text === 'object' ? (text.en ?? '') : (text ?? ''))
export const sourceOf = (source: SeatSource): string =>
  source.kind === 'gamepad'
    ? source.isMissing
      ? 'pad gone'
      : `pad ${source.place}`
    : source.kind === 'keyboard'
      ? source.part
      : 'screen'

export async function company(
  players: number | undefined,
  { phone = false, ...ground }: Partial<Field> & { readonly phone?: boolean } = {},
) {
  return worked(await field({ start: [5, 5], ...ground }), 'room', players, phone)
}

/** Begin a run of `game` on that map, and hand its devices to a spec. `players`: as many as the project says; `map`: `null` = it begins none and is there to join one. */
export async function worked(game: Opened, map: string | null, players: number | undefined, phone = false) {
  const { engine, data } = game
  if (players !== undefined) {
    applyGameSystemsSet(data, { ...data.gameSystems, 'game-ui': { enabled: true, config: { players } } })
    engine.projectChanged()
  }
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (to) => loader.teleport(to))
  const excalibur = game.scene().engine
  const held = new Set<Keys>()
  const tapped = new Set<Keys>()
  const pads: (ReturnType<typeof standInPad> | null)[] = []
  watchGamepads(excalibur, () => pads)
  Object.assign(excalibur.input, {
    keyboard: {
      isHeld: (key: Keys) => held.has(key),
      wasPressed: (key: Keys) => tapped.has(key),
      getKeys: () => [...held],
    },
  })
  if (phone) noteTouchscreen(excalibur)
  if (map !== null) {
    await engine.loadMap(map)
    engine.setRuntimeMode(true)
  }

  let now = 0
  const frame = (times = 1, elapsedMs = 16) => {
    for (let i = 0; i < times; i++) {
      const menus = game.scene().world.systemManager.get(MenuSystem)
      const devices = game.scene().world.systemManager.get(OtherDevicesSystem)
      for (const system of [menus, devices]) if (system) Object.assign(system, { clock: () => now })
      game.frame(1, elapsedMs)
      tapped.clear()
      now += elapsedMs
    }
  }
  /** The make of each, also of one that is gone just now. */
  const names: string[] = []
  const nameOf = (place: number) => names[place] ?? 'pad'
  const hold = (
    place: number,
    buttons: readonly Buttons[] = [],
    stick: [number, number] = [0, 0],
    id = nameOf(place),
  ) => {
    while (pads.length < place) pads.push(null)
    names[place] = id
    pads[place] = standInPad(buttons, stick, { id })
  }
  const keyDown = (key: Keys) => {
    held.add(key)
    tapped.add(key)
    noteKeyboard(excalibur)
  }
  const press = (on: On, deed: Deed) => {
    if (on === 'keys') keyDown(KEY_OF[deed])
    else hold(on, [BUTTON_OF[deed]])
    frame()
    if (on === 'keys') held.delete(KEY_OF[deed])
    else hold(on)
    frame()
  }
  const menu = () => SessionState.get(game.scene(), MenuStateComponent)
  const page = () => {
    const open = menu()
    return open ? topMenuPage(open) : null
  }
  const find = (playerId: string) =>
    game.heroes().find((one) => one.isActive && one.get(PlayerComponent)?.playerId === playerId) as Actor | undefined
  frame(2)
  return {
    ...game,
    frame,
    held,
    pads,
    hold,
    keyDown,
    press,
    find,
    page,
    /** A finger or a mouse was used. */
    finger: () => noteFinger(excalibur),
    click: () => noteClick(excalibur),
    screen: (wish: Partial<TouchInputComponent>) =>
      Object.assign(SessionState.get(game.scene(), TouchInputComponent) ?? {}, wish),
    pageId: () => page()?.id ?? null,
    rows: () => page()?.rows.map(({ id }) => id) ?? [],
    labels: () => page()?.rows.map(({ label }) => english(label)) ?? [],
    hand: () => SessionState.get(game.scene(), MenuHandComponent)?.hand ?? null,
    /** Go to a row with one's own device and confirm there. */
    pick(on: On, row: string) {
      for (let i = 0; i < 20 && page()?.rows[page()?.cursor ?? 0]?.id !== row; i++) press(on, 'down')
      if (page()?.rows[page()?.cursor ?? 0]?.id !== row) throw new Error(`${row} is not on ${page()?.id}`)
      press(on, 'ok')
    },
    /** A page that opened between two frames, before this clock was the one of the menus: it listens by this clock too. */
    onThisClock() {
      const input = SessionState.get(game.scene(), MenuInputComponent)
      if (input) input.hearsFrom = input.hearsKeysFrom = now + UNASKED_SETTLE_MS
    },
    /** Long enough for a page nobody asked for to listen. */
    look: () => frame(Math.ceil(UNASKED_SETTLE_MS / 16) + 1),
    seats: () => engine.seats.map(({ playerId, source }) => `${playerId} ${sourceOf(source)}`),
    /** Which way everybody goes in so many frames. */
    went(frames = 8) {
      const heroes = ['local', 'player-2', 'player-3', 'player-4'].flatMap((id) => {
        const one = find(id)
        return one ? [{ id, one, from: one.pos.clone() }] : []
      })
      frame(frames)
      return Object.fromEntries(
        heroes.map(({ id, one, from }) => [
          id,
          [Math.sign(Math.round(one.pos.x - from.x)), Math.sign(Math.round(one.pos.y - from.y))],
        ]),
      )
    },
    /** Each line of news there is, one after the other. */
    news(frames = 420) {
      const seen: string[] = []
      for (let i = 0; i < frames; i++) {
        frame()
        const value = SessionState.get(game.scene(), HudStateComponent)?.values.get(PLAYER_NEWS_SLOT)
        const text = value && typeof value === 'object' && 'text' in value ? value.text : null
        if (text !== null && text !== seen.at(-1)) seen.push(text)
      }
      return seen
    },
    async arrived() {
      await engine.whenSettled()
      for (let i = 0; i < 3; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0))
      frame()
    },
  }
}
