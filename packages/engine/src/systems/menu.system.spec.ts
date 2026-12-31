/**
 * A menu under real input: what is picked, what is drawn and when. The pages
 * are the spec's own; what a pause does with its page is in
 * `scenes/paused-run.spec.ts`.
 */
import { describe, expect, it } from '@gjsify/unit'
import { type Engine, EventEmitter, Keys, PointerType, Scene, type ScreenElement } from 'excalibur'

import { MenuInputComponent, MenuStateComponent } from '../components/index.ts'
import { setCoveredAreas } from '../services/covered-areas.ts'
import { setPictureSize } from '../services/game-picture.ts'
import {
  closeMenu,
  openMenu,
  popMenuPage,
  pushMenuPage,
  replaceMenuPage,
  topMenuPage,
  turnMenuPage,
} from '../services/menu-state.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { isRunPaused, pauseRun, resumeRun } from '../services/run-pause.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { setUiSkin } from '../services/scene-skin.ts'
import { setUiInset } from '../services/ui-inset.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { EngineEvent, type EngineEventMap, type MenuPage } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { InputSystem } from './input.system.ts'
import { MenuSystem, PAGE_SETTLE_MS, UNASKED_SETTLE_MS } from './menu.system.ts'

/** The pages need a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const page = (id: string, count: number, over: Partial<MenuPage> = {}): MenuPage => ({
  id,
  title: { en: 'Things', de: 'Sachen' },
  rows: Array.from({ length: count }, (_, i) => ({
    id: `r${i}`,
    label: { en: `Thing ${i}`, de: `Sache ${i}` },
    ...(i === 2 ? { disabled: { en: 'Not while it rains', de: 'Nicht bei Regen' } } : {}),
  })),
  cursor: 0,
  ...over,
})

/** `page` with words instead of buttons in some places. */
const withWords = (page: MenuPage, ...at: number[]): MenuPage => ({
  ...page,
  rows: page.rows.map((row, i) => (at.includes(i) ? { id: row.id, label: row.label, kind: 'text' } : row)),
})

async function game() {
  await loadPixelFont()
  const keys = new Set<Keys>()
  const pointers = new EventEmitter()
  const reads = { screen: 0 }
  const screen = { resolution: { width: 360, height: 640 }, pixelRatio: 1, contentAreaOffset: { x: 0, y: 0 } }
  const engine = {
    get screen() {
      reads.screen++
      return screen
    },
    input: { pointers, keyboard: { isHeld: (key: Keys) => keys.has(key) } },
  } as unknown as Engine
  const scene = new Scene()
  scene.engine = engine
  const events = new EventEmitter<EngineEventMap>()
  // The clock stands a long while on at every reading, so a finger is heard at once.
  const clock = { now: 0, step: 1000 }
  const menu = new MenuSystem(events, { default: 'en', others: ['de'] }, undefined, {}, () => {
    clock.now += clock.step
    return clock.now
  })
  const systems = [new InputSystem(), menu]
  for (const system of systems) {
    scene.world.add(system)
    system.onInitialize(scene.world, scene)
  }
  applyRuntimeMode(scene, true)

  const heard: string[] = []
  events.on(EngineEvent.MENU_OPENED, (e) => void heard.push(`opened ${e.page}`))
  events.on(EngineEvent.MENU_ROW_PICKED, (e) => void heard.push(`picked ${e.page}/${e.row}`))
  events.on(EngineEvent.MENU_CLOSED, (e) => void heard.push(`closed ${e.page}`))

  const frame = (times = 1) => {
    for (let i = 0; i < times; i++) for (const system of systems) system.onUpdate(16)
  }
  const elements = () =>
    scene.world.entityManager.entities.filter((e) => e.isActive && 'graphics' in e) as unknown as ScreenElement[]
  const row = (name: string) => elements().find((e) => e.name === name)
  const middleOf = (name: string) => {
    const { pos, graphics } = row(name)!
    return { x: pos.x + graphics.localBounds.width / 2, y: pos.y + graphics.localBounds.height / 2 }
  }
  const send = (type: string, { x, y }: { x: number; y: number }, pointerId = 1, pointerType = PointerType.Touch) =>
    void pointers.emit(type, { pointerId, pointerType, screenPos: { x, y } } as never)
  return {
    scene,
    engine,
    events,
    screen,
    menu,
    reads,
    heard,
    frame,
    elements,
    row,
    middleOf,
    send,
    pointers,
    clock,
    keys,
    cursor: () => topMenuPage(SessionState.get(scene, MenuStateComponent)!).cursor,
    /** The rows on screen. */
    visible: () =>
      elements()
        .filter((e) => /-r\d+$/.test(e.name) && e.graphics.isVisible)
        .map((e) => e.name.split('-')[1]),
    tap(key: Keys) {
      keys.add(key)
      frame(2)
      keys.clear()
      frame(2)
    },
    /** How many canvases `what` draws. */
    canvases(what: () => void): number {
      const create = document.createElement
      let made = 0
      document.createElement = ((...args: Parameters<typeof create>) => {
        made++
        return create.apply(document, args)
      }) as typeof create
      try {
        what()
      } finally {
        document.createElement = create
      }
      return made
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a menu that is not open', async () => {
    await it('looks at nothing, draws nothing and holds nothing', async () => {
      const g = await game()
      g.reads.screen = 0
      expect(g.canvases(() => g.menu.onUpdate())).toBe(0)
      expect([g.reads.screen, g.elements().length]).toStrictEqual([0, 0])
      openMenu(g.scene, page('a', 3))
      g.frame()
      closeMenu(g.scene)
      g.reads.screen = 0
      g.menu.onUpdate()
      expect([g.reads.screen, g.elements().length]).toStrictEqual([0, 0])
      expect(SessionState.get(g.scene, MenuInputComponent)).toBe(null)
    })
  })

  await describe('the cursor of a menu', async () => {
    await it('stays on its row when others come and go around it', async () => {
      const g = await game()
      const { rows } = page('a', 5)
      openMenu(g.scene, page('a', 5, { rows: [rows[1], rows[3]], cursor: 1 }))
      replaceMenuPage(g.scene, page('a', 5, { rows: [rows[0], rows[1], rows[3], rows[4]] }))
      expect(g.cursor()).toBe(2)
      replaceMenuPage(g.scene, page('a', 5, { rows: [rows[0]] }))
      expect(g.cursor()).toBe(0)
    })

    await it('goes around both ends, one row per press', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4))
      g.tap(Keys.Up)
      expect(g.cursor()).toBe(3)
      g.tap(Keys.Down)
      g.tap(Keys.Down)
      expect(g.cursor()).toBe(1)
      g.tap(Keys.Enter)
      expect(g.heard).toStrictEqual(['opened a', 'picked a/r1'])
    })

    await it('stands on a disabled row, which cannot be picked by key or finger', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4))
      g.tap(Keys.Down)
      g.tap(Keys.Down)
      expect(g.cursor()).toBe(2)
      g.tap(Keys.Enter)
      g.tap(Keys.Up)
      const at = g.middleOf('a-r2')
      g.send('down', at)
      g.send('up', at)
      expect(g.cursor()).toBe(2)
      expect(g.heard).toStrictEqual(['opened a'])
    })

    await it('goes past a row that is there to be read, which is no button', async () => {
      const g = await game()
      openMenu(g.scene, withWords(page('notes', 4), 1))
      g.frame()
      g.tap(Keys.Down)
      expect(g.cursor()).toBe(2)
      g.tap(Keys.Up)
      expect(g.cursor()).toBe(0)
      const spot = g.middleOf('notes-r1')
      g.send('down', spot)
      g.frame()
      g.send('up', spot)
      expect(g.heard).toStrictEqual(['opened notes'])
    })

    await it('begins on a button, also when the page is built again with words in its place', async () => {
      const g = await game()
      openMenu(g.scene, withWords(page('a', 4), 0))
      g.frame()
      expect(g.cursor()).toBe(1)
      replaceMenuPage(g.scene, withWords(page('a', 4), 0, 1, 2))
      g.frame()
      expect(g.cursor()).toBe(3)
      // Nothing but words: nothing looks chosen, and no key picks.
      openMenu(g.scene, withWords(page('b', 2), 0, 1))
      g.frame()
      g.tap(Keys.Down)
      g.tap(Keys.Enter)
      expect(g.heard).toStrictEqual(['opened a', 'closed a', 'opened b'])
    })

    await it('moves the words of a long page, and picks nothing that is out of sight', async () => {
      const g = await game()
      openMenu(g.scene, withWords(page('long', 30), ...Array.from({ length: 29 }, (_, i) => i + 1)))
      g.frame()
      const top = g.visible()
      g.tap(Keys.Down)
      expect([g.cursor(), g.visible()[0]]).toStrictEqual([0, 'r1'])
      g.tap(Keys.Enter)
      expect([g.heard, g.visible()]).toStrictEqual([['opened long'], top])
      g.tap(Keys.Enter)
      expect(g.heard).toStrictEqual(['opened long', 'picked long/r0'])
      g.tap(Keys.Up)
      expect(g.visible().at(-1)).toBe('r29')
    })

    await it('takes no key that was down as the menu opened', async () => {
      const g = await game()
      g.frame()
      const input = g.scene.engine.input.keyboard as unknown as { isHeld: (key: Keys) => boolean }
      const isHeld = input.isHeld
      input.isHeld = (key) => key === Keys.Enter || key === Keys.Down
      g.frame()
      openMenu(g.scene, page('a', 4))
      g.frame(3)
      expect([g.cursor(), g.heard.length]).toStrictEqual([0, 1])
      input.isHeld = isHeld
      g.frame()
      g.tap(Keys.Enter)
      expect(g.heard[1]).toBe('picked a/r0')
    })
  })

  await describe('the run behind a menu', async () => {
    await it('stands still for as long as one is open', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4))
      expect(isRunPaused(g.scene)).toBe(true)
      // It is not the player's pause: only the menu ends it.
      expect([pauseRun(g.scene), resumeRun(g.scene), isRunPaused(g.scene)]).toStrictEqual([false, false, true])
      openMenu(g.scene, page('b', 4))
      closeMenu(g.scene, 'a')
      expect(isRunPaused(g.scene)).toBe(true)
      closeMenu(g.scene)
      expect(isRunPaused(g.scene)).toBe(false)
    })

    await it('stays paused when the player had paused it', async () => {
      const g = await game()
      pauseRun(g.scene)
      openMenu(g.scene, page('a', 4))
      closeMenu(g.scene)
      expect([isRunPaused(g.scene), resumeRun(g.scene), isRunPaused(g.scene)]).toStrictEqual([true, true, false])
    })
  })

  await describe('the pages of a menu', async () => {
    await it('go back to the row the page below was left on', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4))
      g.tap(Keys.Down)
      pushMenuPage(g.scene, page('b', 3))
      g.frame()
      expect(g.row('a-window')).toBe(undefined)
      g.tap(Keys.Up)
      expect(g.cursor()).toBe(2)
      g.tap(Keys.Escape)
      expect([topMenuPage(SessionState.get(g.scene, MenuStateComponent)!).id, g.cursor()]).toStrictEqual(['a', 1])
      expect(g.row('a-window') !== undefined).toBe(true)
      // The lowest page has nowhere to go back to.
      g.tap(Keys.Escape)
      expect(popMenuPage(g.scene)).toBe(false)
      expect(g.heard).toStrictEqual(['opened a'])
    })

    await it('go back with the gesture of a host as with the cancel key', async () => {
      const g = await game()
      const back = () => {
        g.events.emit(EngineEvent.MENU_LEAVE_REQUESTED, {})
        g.frame()
      }
      back()
      openMenu(g.scene, page('low', 2, { cancel: 'r1' }))
      pushMenuPage(g.scene, page('high', 2))
      back()
      expect(g.heard).toStrictEqual(['opened low'])
      back()
      expect(g.heard).toStrictEqual(['opened low', 'picked low/r1'])
    })

    await it('stay where they were when the page is replaced, cursor and rows', async () => {
      const g = await game()
      expect(replaceMenuPage(g.scene, page('long', 30))).toBe(false)
      openMenu(g.scene, page('low', 2))
      pushMenuPage(g.scene, page('long', 30))
      g.frame()
      for (let i = 0; i < 20; i++) g.tap(Keys.Down)
      g.tap(Keys.Up)
      const before = g.visible()
      expect(before[0] !== 'r0').toBe(true)
      replaceMenuPage(g.scene, page('long', 30))
      g.frame()
      expect([g.cursor(), g.visible()]).toStrictEqual([19, before])
      replaceMenuPage(g.scene, page('long', 5))
      g.frame()
      expect(g.cursor()).toBe(4)
      expect(replaceMenuPage(g.scene, page('other', 5))).toBe(false)
      replaceMenuPage(g.scene, page('low', 4))
      g.frame()
      expect(g.visible()).toHaveLength(5)
      g.tap(Keys.Escape)
      expect(g.visible()).toStrictEqual(['r0', 'r1', 'r2', 'r3'])
      expect(g.heard).toStrictEqual(['opened low'])
    })

    await it('pick the row a cancel stands for, when the page names one', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4, { cancel: 'r3' }))
      g.frame()
      g.tap(Keys.Escape)
      expect(g.heard).toStrictEqual(['opened a', 'picked a/r3'])
    })

    await it('are gone with the run, and with another menu', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 2))
      openMenu(g.scene, page('b', 2))
      applyRuntimeMode(g.scene, false)
      expect(g.heard).toStrictEqual(['opened a', 'closed a', 'opened b', 'closed b'])
      expect(g.elements().length).toBe(0)
      expect(pushMenuPage(g.scene, page('c', 2))).toBe(false)
      openMenu(g.scene, page('d', 2))
      g.menu.dispose()
      expect(g.elements().length).toBe(0)
      expect(g.heard.slice(4)).toStrictEqual(['opened d', 'closed d'])
    })
  })

  await describe('words between the buttons', async () => {
    await it('do not take the cursor from a tap, a button does', async () => {
      const g = await game()
      const { rows, ...rest } = page('b', 3)
      openMenu(g.scene, { ...rest, rows: rows.map((row, i) => (i === 1 ? { ...row, kind: 'text' } : row)) })
      g.frame()
      const tapOn = (row: string) => {
        g.send('down', g.middleOf(row))
        g.send('up', g.middleOf(row))
        g.frame()
        return g.cursor()
      }
      expect([tapOn('b-r1'), tapOn('b-r2')]).toStrictEqual([0, 2])
    })
  })

  await describe('a page that is there to be read', async () => {
    /** Texts, and the row that leads on below them. */
    const reading = (id: string, count: number): MenuPage => {
      const { rows, ...rest } = page(id, count)
      const onward = `r${count - 1}`
      return { ...rest, rows: rows.map((row) => (row.id === onward ? row : { ...row, kind: 'text' })), onward }
    }
    const picked = (g: Awaited<ReturnType<typeof game>>) => g.heard.filter((line) => line.startsWith('picked'))
    const tapAt = (g: Awaited<ReturnType<typeof game>>, at: { x: number; y: number }) => {
      g.send('down', at)
      g.send('up', at)
      g.frame()
    }

    await it('has the cursor on the way on, and leads on from a tap beside the window or on a text', async () => {
      const g = await game()
      openMenu(g.scene, reading('a', 2))
      g.frame()
      expect(g.cursor()).toBe(1)
      tapAt(g, { x: 5, y: 5 })
      tapAt(g, g.middleOf('a-r0'))
      tapAt(g, g.middleOf('a-r1'))
      g.tap(Keys.Up)
      g.tap(Keys.Enter)
      expect(picked(g)).toStrictEqual(Array(4).fill('picked a/r1'))
    })

    await it('shows every row before it leads on, by key and by finger', async () => {
      for (const go of ['key', 'finger'] as const) {
        const g = await game()
        openMenu(g.scene, reading('long', 30))
        g.frame()
        const seen = new Set(g.visible())
        expect([g.cursor(), g.visible()[0]]).toStrictEqual([0, 'r0'])
        let turns = 0
        while (picked(g).length === 0 && turns++ < 30) {
          if (go === 'key') g.tap(Keys.Enter)
          else tapAt(g, { x: 5, y: 5 })
          for (const row of g.visible()) seen.add(row)
        }
        expect([seen.size, picked(g), turns < 10]).toStrictEqual([30, ['picked long/r29'], true])
      }
    })

    await it('is not turned by a finger that moved its rows, nor twice by two quick taps', async () => {
      const g = await game()
      openMenu(g.scene, reading('long', 30))
      g.frame()
      const at = g.middleOf('long-r3')
      g.send('down', at)
      g.send('move', { x: at.x, y: at.y - 200 })
      g.send('up', { x: at.x, y: at.y - 200 })
      g.frame()
      const { cursor } = g
      const before = [g.visible(), cursor()]
      expect(before[0]).not.toContain('r0')
      g.clock.step = 0
      turnMenuPage(g.scene, reading('next', 2))
      g.frame()
      tapAt(g, { x: 5, y: 5 })
      expect(picked(g)).toStrictEqual([])
    })

    await it('turns no page to be read with a finger that strayed', async () => {
      const g = await game()
      openMenu(g.scene, reading('short', 2))
      g.frame()
      g.send('down', { x: 5, y: 5 })
      g.send('move', { x: 5, y: 60 })
      g.send('up', { x: 5, y: 60 })
      expect(picked(g)).toStrictEqual([])
      tapAt(g, { x: 5, y: 5 })
      expect(picked(g).length).toBe(1)
    })

    await it('begins at its top again on a screen that no longer shows all of it', async () => {
      const g = await game()
      openMenu(g.scene, reading('a', 7))
      g.frame()
      expect(g.cursor()).toBe(6)
      g.screen.resolution = { width: 640, height: 240 }
      g.frame()
      expect([g.visible()[0], g.cursor()]).toStrictEqual(['r0', 0])
    })
  })

  await describe('a finger on a menu', async () => {
    await it('picks the row it lands on and leaves from', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4))
      g.frame()
      const [one, three] = [g.middleOf('a-r1'), g.middleOf('a-r3')]
      g.send('down', one)
      g.send('move', three)
      g.send('up', three)
      g.send('down', one)
      g.send('cancel', one)
      g.send('up', one)
      expect(g.heard.length).toBe(1)
      g.send('down', one)
      g.send('down', three, 2)
      g.send('up', three, 2)
      g.send('up', one)
      expect(g.heard.slice(1)).toStrictEqual(['picked a/r1'])
      expect(g.cursor()).toBe(1)
    })

    await it('is not heard by a page that has only just appeared, while keys are', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4))
      g.frame()
      const tap = () => {
        const at = g.middleOf(`${topMenuPage(SessionState.get(g.scene, MenuStateComponent)!).id}-r1`)
        g.send('down', at)
        g.send('up', at)
      }
      const picked = () => g.heard.filter((line) => line.startsWith('picked'))
      tap()
      g.clock.step = 0
      pushMenuPage(g.scene, page('b', 4))
      g.frame()
      tap()
      expect(picked()).toStrictEqual(['picked a/r1'])
      g.tap(Keys.Enter)
      expect(picked()).toStrictEqual(['picked a/r1', 'picked b/r0'])
      g.clock.now += PAGE_SETTLE_MS - 1
      tap()
      expect(picked().length).toBe(2)
      g.clock.now += 1
      // The same page built again is no new one.
      replaceMenuPage(g.scene, page('b', 4))
      g.frame()
      tap()
      expect(picked()[2]).toBe('picked b/r1')
      popMenuPage(g.scene)
      g.frame()
      tap()
      expect(picked().length).toBe(3)
    })

    await it('and no key either, where the page came by itself in the middle of a fight', async () => {
      const g = await game()
      g.clock.step = 0
      openMenu(g.scene, page('a', 4, { comesByItself: true }))
      g.frame()
      const picked = () => g.heard.filter((line) => line.startsWith('picked'))
      for (const key of [Keys.Down, Keys.Space, Keys.Enter]) g.tap(key)
      g.keys.add(Keys.Down)
      g.frame()
      g.clock.now += UNASKED_SETTLE_MS
      g.frame(3)
      // Still down from before: it has to come up first.
      expect([g.cursor(), picked()]).toStrictEqual([0, []])
      g.keys.clear()
      g.frame()
      g.tap(Keys.Down)
      g.tap(Keys.Space)
      expect([g.cursor(), picked()]).toStrictEqual([1, ['picked a/r1']])
      // A page the player opened from there is one they asked for.
      pushMenuPage(g.scene, page('b', 4))
      g.frame()
      g.tap(Keys.Enter)
      expect(picked()).toStrictEqual(['picked a/r1', 'picked b/r0'])
    })

    await it('reaches the whole width of a row', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 4))
      g.frame()
      const { pos, graphics } = g.row('a-r1')!
      const { width, height } = graphics.localBounds
      expect(height >= 48).toBe(true)
      for (const at of [
        { x: pos.x + 1, y: pos.y + 1 },
        { x: pos.x + width - 1, y: pos.y + height - 1 },
      ]) {
        g.send('down', at)
        g.send('up', at)
      }
      expect(g.heard.length).toBe(3)
    })

    await it('moves the rows of a long page and picks none, with the cursor in sight', async () => {
      const g = await game()
      g.screen.resolution = { width: 360, height: 480 }
      openMenu(g.scene, page('a', 12))
      g.frame()
      const before = g.visible()
      expect(before.length < 12 && before[0] === 'r0').toBe(true)
      const from = g.middleOf('a-r3')
      g.send('down', from)
      g.send('move', { x: from.x, y: from.y - 110 })
      g.send('up', { x: from.x, y: from.y - 110 })
      g.frame()
      expect(g.visible()[0]).toBe('r2')
      expect(g.cursor()).toBe(2)
      expect(g.heard.length).toBe(1)
      g.pointers.emit('wheel', { deltaY: 1 } as never)
      g.frame()
      expect(g.visible()[0]).toBe('r3')
      g.tap(Keys.Up)
      expect(g.visible()[0]).toBe('r2')
    })

    for (const ratio of [1, 3]) {
      await it(`picks nothing with a finger that strayed at the end of a page (ratio: ${ratio})`, async () => {
        const g = await game()
        g.screen.pixelRatio = ratio
        openMenu(g.scene, page('a', 3))
        g.frame()
        const at = g.middleOf('a-r1')
        const swipe = (by: { x: number; y: number }, back: boolean, pointerType = PointerType.Touch) => {
          const to = { x: at.x + by.x, y: at.y + by.y }
          g.send('down', at, 1, pointerType)
          g.send('move', to, 1, pointerType)
          g.send('up', back ? at : to, 1, pointerType)
          g.frame()
          return g.heard.length - 1
        }
        // All of them leave from the row they landed on.
        expect(swipe({ x: 30, y: 0 }, false)).toBe(0)
        expect(swipe({ x: 0, y: 23 }, false)).toBe(1)
        expect(swipe({ x: 0, y: 40 }, true)).toBe(1)
        // A mouse does not tremble, and is used on a button as everywhere.
        expect(swipe({ x: 30, y: 0 }, false, PointerType.Mouse)).toBe(2)
      })
    }

    await it('hears a swipe that is over within one frame, where the move comes after the up', async () => {
      const g = await game()
      g.screen.resolution = { width: 360, height: 480 }
      openMenu(g.scene, page('a', 12))
      g.frame()
      const swipe = (from: { x: number; y: number }, to: { x: number; y: number }) => {
        g.send('down', from)
        g.send('up', to)
        g.send('move', to)
        g.frame()
      }
      const from = g.middleOf('a-r3')
      swipe(from, { x: from.x, y: from.y - 110 })
      expect([g.visible()[0], g.heard.length]).toStrictEqual(['r2', 1])
      // A short one leaves from the row it landed on, and is no press on it.
      const { pos, graphics } = g.row('a-r3')!
      const { height } = graphics.localBounds
      swipe({ x: pos.x + 9, y: pos.y + 2 }, { x: pos.x + 9, y: pos.y + height - 2 })
      expect([g.visible()[0], g.heard.length]).toStrictEqual(['r1', 1])
    })

    await it('and the cursor show every row, saying where more of them are', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 12))
      g.frame()
      const arrows = () => ['a-up', 'a-down'].map((name) => g.row(name)!.graphics.isVisible)
      expect(arrows()).toStrictEqual([false, true])
      const seen = new Set<string>()
      for (let i = 0; i < 12; i++) {
        for (const name of g.visible()) seen.add(name)
        expect(g.visible()).toContain(`r${g.cursor()}`)
        if (g.cursor() === 6) expect(arrows()).toStrictEqual([false, true])
        if (g.cursor() === 11) expect(arrows()).toStrictEqual([true, false])
        g.tap(Keys.Down)
      }
      expect(seen.size).toBe(12)
      expect([g.cursor(), g.visible()[0]]).toStrictEqual([0, 'r0'])
    })
  })

  await describe('the picture of a menu', async () => {
    await it('is drawn once and stays', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 6))
      g.frame()
      const elements = g.elements()
      expect(g.canvases(() => g.frame(20))).toBe(0)
      expect(g.elements()).toStrictEqual(elements)
      // The cursor draws a look nobody has seen yet, and none a second time.
      expect(g.canvases(() => g.tap(Keys.Down)) > 0).toBe(true)
      g.tap(Keys.Up)
      expect(g.canvases(() => g.tap(Keys.Down))).toBe(0)
    })

    await it('is drawn again when the surface, what covers it, the skin or the language is another one', async () => {
      const g = await game()
      openMenu(g.scene, page('a', 6))
      g.frame()
      const changes: Record<string, () => void | Promise<void>> = {
        surface: () => {
          g.screen.resolution = { width: 640, height: 360 }
        },
        density: () => {
          g.screen.pixelRatio = 2
        },
        inset: () => setUiInset(g.engine, { bottom: 60 }),
        covered: () => setCoveredAreas(g.engine, [{ x: 0, y: 0, width: 640, height: 60 }]),
        picture: () => setPictureSize(g.engine, { width: 320, height: 180 }),
        skin: () => setUiSkin(g.engine, resolveUiSkin({ base: 'night' }), (path) => path),
        language: () => g.menu.setLocale('de'),
      }
      for (const [name, change] of Object.entries(changes)) {
        const window = g.row('a-window')
        await change()
        g.frame()
        expect(`${name}: ${g.row('a-window') === window}`).toBe(`${name}: false`)
        expect(g.canvases(() => g.frame(3))).toBe(0)
      }
    })
  })
}
