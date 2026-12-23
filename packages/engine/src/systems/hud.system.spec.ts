/**
 * The HUD drawer: what makes it draw, and where the slots end up. The owner of
 * a value is played by the spec, so any kind of slot can be looked at here.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Engine, Scene, type ScreenElement } from 'excalibur'

import { HudStateComponent } from '../components/hud-state.component.ts'
import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { pipColumns } from '../services/hud-raster.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { setUiSkin } from '../services/scene-skin.ts'
import { setUiInset } from '../services/ui-inset.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { SessionState } from '../utils/session-state.ts'
import { HudSystem } from './hud.system.ts'

/** Drawing needs a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const HEARTS: HudSlotSpec = { id: 'hearts', kind: 'pips', icon: 'heart', anchor: 'top-left', order: 0 }
const COINS: HudSlotSpec = { id: 'coins', kind: 'counter', icon: 'coin', anchor: 'top-left', order: 1 }
const PROMPT: HudSlotSpec = { id: 'prompt', kind: 'prompt', icon: 'action', anchor: 'bottom', order: 0 }
const ALL = [COINS, PROMPT, HEARTS]

async function game(slots: readonly HudSlotSpec[] = ALL, width = 360, height = 640) {
  await loadPixelFont()
  const scene = new Scene()
  const screen = { resolution: { width, height }, pixelRatio: 1, contentAreaOffset: { x: 0, y: 0 } }
  scene.engine = { screen } as unknown as Engine
  const hud = new HudSystem(slots)
  hud.onInitialize(scene.world, scene)
  applyRuntimeMode(scene, true)

  const element = (id: string) =>
    scene.world.entityManager.entities.find((e) => e.name === `hud-${id}` && e.isActive) as ScreenElement | undefined
  /** A new graphic each time the slot is drawn. */
  const graphic = (id: string) => element(id)?.graphics.current
  const rect = (id: string) => {
    const { pos, graphics } = element(id) as ScreenElement
    const { width, height } = graphics.localBounds
    return { left: pos.x, top: pos.y, right: pos.x + width, bottom: pos.y + height }
  }
  const tick = () => hud.onUpdate(16)
  const set = (id: string, value: Parameters<typeof setHudSlot>[2]) => setHudSlot(scene, id, value)
  return { scene, screen, hud, element, graphic, rect, tick, set }
}

/** `it`, on the leg that has a canvas. */
const drawn = (name: string, body: () => Promise<void>) =>
  it(name, async () => {
    if (DOM_AVAILABLE) await body()
  })

export default async () => {
  await describe('setHudSlot', async () => {
    await it('marks a slot only when its value differs', async () => {
      const scene = new Scene()
      setHudSlot(scene, 'hearts', { filled: 2, total: 3 })
      const state = SessionState.get(scene, HudStateComponent) as HudStateComponent
      expect([...state.dirty]).toStrictEqual(['hearts'])
      state.dirty.clear()
      setHudSlot(scene, 'hearts', { filled: 2, total: 3 })
      setHudSlot(scene, 'coins', null)
      expect(state.dirty.size).toBe(0)
      setHudSlot(scene, 'hearts', { filled: 1, total: 3 })
      setHudSlot(scene, 'coins', 0)
      expect([...state.dirty]).toStrictEqual(['hearts', 'coins'])
    })
  })

  await describe('pipColumns', async () => {
    await it('puts ten in a row at most, and fewer where they do not fit', async () => {
      expect(pipColumns(3, 172)).toBe(3)
      expect(pipColumns(20, 172)).toBe(10)
      expect(pipColumns(20, 1000)).toBe(10)
      expect(pipColumns(20, 100)).toBe(5)
      expect(pipColumns(20, 0)).toBe(1)
    })
  })

  await describe('HudSystem', async () => {
    await drawn('draws nothing again while nothing changed', async () => {
      const { tick, set, graphic } = await game()
      set('hearts', { filled: 3, total: 3 })
      tick()
      const first = graphic('hearts')
      expect(first).toBeDefined()
      set('hearts', { filled: 3, total: 3 })
      tick()
      expect(graphic('hearts')).toBe(first)
    })

    await drawn('draws only the slot whose value changed', async () => {
      const { tick, set, graphic } = await game()
      set('hearts', { filled: 3, total: 3 })
      set('coins', 5)
      tick()
      const [hearts, coins] = [graphic('hearts'), graphic('coins')]
      set('coins', 6)
      tick()
      expect(graphic('hearts')).toBe(hearts)
      expect(graphic('coins') === coins).toBe(false)
    })

    await drawn('shows a counter and a prompt, and neither without a value', async () => {
      const { tick, set, element, rect } = await game()
      set('coins', 0)
      set('prompt', 'Read')
      tick()
      expect(element('hearts')).toBeUndefined()
      const short = rect('coins')
      expect(rect('prompt').bottom).toBe(640 - 8)
      set('coins', 12345)
      set('prompt', null)
      tick()
      expect(rect('coins').right > short.right).toBe(true)
      expect(element('prompt')).toBeUndefined()
    })

    await drawn('stacks slots at one anchor in order, without overlap', async () => {
      const { tick, set, rect } = await game()
      set('coins', 5)
      set('hearts', { filled: 20, total: 20 })
      tick()
      expect(rect('coins').top).toBe(rect('hearts').bottom + 2)
      // The upper one shrinks to one row: the lower one moves up without being drawn.
      set('hearts', { filled: 3, total: 3 })
      tick()
      expect(rect('coins').top).toBe(rect('hearts').bottom + 2)
    })

    await drawn('wraps twenty hearts in their half of a 360 px screen', async () => {
      const { tick, set, rect } = await game()
      set('hearts', { filled: 10, total: 10 })
      tick()
      const one = rect('hearts')
      set('hearts', { filled: 13, total: 20 })
      tick()
      const two = rect('hearts')
      expect(two.right <= 180).toBe(true)
      expect(two.right).toBe(one.right)
      expect(two.bottom).toBe(one.bottom + 16)
    })

    await drawn('keeps to whole device pixels and to the safe area', async () => {
      const { scene, screen, tick, set, rect } = await game(ALL, 361, 803)
      screen.pixelRatio = 3
      setUiInset(scene.engine, { top: 47, left: 5 })
      set('hearts', { filled: 1, total: 5 })
      tick()
      const { left, top, right, bottom } = rect('hearts')
      for (const edge of [left, top, right, bottom]) {
        expect(Math.abs(edge * 3 - Math.round(edge * 3)) < 1e-6).toBe(true)
      }
      expect(top >= 47 && left >= 5).toBe(true)
    })

    await drawn('draws anew for another skin, size, scale or safe area', async () => {
      const { scene, screen, tick, set, graphic } = await game()
      set('hearts', { filled: 2, total: 3 })
      tick()
      const changes = [
        () => setUiSkin(scene.engine, resolveUiSkin({ base: 'wood' }), (path) => path),
        () => Object.assign(screen, { resolution: { width: 720, height: 1280 } }),
        () => Object.assign(screen, { pixelRatio: 2 }),
        () => setUiInset(scene.engine, { top: 30 }),
      ]
      for (const change of changes) {
        const before = graphic('hearts')
        await change()
        tick()
        const after = graphic('hearts')
        expect(after === before).toBe(false)
        tick()
        expect(graphic('hearts')).toBe(after)
      }
    })

    await drawn('is on screen during a run only', async () => {
      const { scene, tick, set, element } = await game()
      set('hearts', { filled: 2, total: 3 })
      tick()
      applyRuntimeMode(scene, false)
      tick()
      expect(element('hearts')).toBeUndefined()
      applyRuntimeMode(scene, true)
      tick()
      expect(element('hearts')).toBeDefined()
    })

    await drawn('shows no slot that no enabled system declares, and takes its own along', async () => {
      const { scene, tick, set, element, hud } = await game([COINS])
      set('coins', 3)
      set('hearts', { filled: 2, total: 3 })
      tick()
      expect(element('coins')).toBeDefined()
      expect(element('hearts')).toBeUndefined()
      hud.dispose()
      expect(element('coins')).toBeUndefined()
      const next = new HudSystem([HEARTS])
      next.onInitialize(scene.world, scene)
      next.onUpdate(16)
      expect(element('hearts')).toBeDefined()
    })
  })
}
