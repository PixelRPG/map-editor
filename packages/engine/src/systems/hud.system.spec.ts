/**
 * The HUD drawer: what makes it draw, and where the slots end up. The owner of
 * a value is played by the spec, so any kind of slot can be looked at here.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Color, type Engine, Scene, type ScreenElement, type Vector, vec } from 'excalibur'

import { ControlLockComponent } from '../components/control-lock.component.ts'
import { HudStateComponent } from '../components/hud-state.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { setPictureSize } from '../services/game-picture.ts'
import { setCoveredAreas } from '../services/covered-areas.ts'
import { pipColumns } from '../services/hud-raster.ts'
import { SoundCueView } from '../services/sound-cue-view.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { placeUi } from '../services/ui-anchor.ts'
import { pauseRun, resumeRun } from '../services/run-pause.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { noteTouch, sceneTouchLayout } from '../services/scene-touch.ts'
import { claimUi, coveredUi, occupiedUi, reservedUi, scenePicture } from '../services/scene-ui.ts'
import { setUiSkin } from '../services/scene-skin.ts'
import { setUiInset } from '../services/ui-inset.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import type { ProjectUi } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { HudSystem } from './hud.system.ts'

/** Drawing needs a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const HEARTS: HudSlotSpec = { id: 'hearts', kind: 'pips', icon: 'heart', anchor: 'top-left', order: 0 }
const COINS: HudSlotSpec = { id: 'coins', kind: 'counter', icon: 'coin', anchor: 'top-left', order: 1 }
const PROMPT: HudSlotSpec = { id: 'prompt', kind: 'prompt', icon: 'action', anchor: 'bottom', order: 0 }
const LINE: HudSlotSpec = { id: 'line', kind: 'line', anchor: 'top', order: 0 }
const ALL = [COINS, PROMPT, HEARTS]

async function game(slots: readonly HudSlotSpec[] = ALL, width = 360, height = 640, project: ProjectUi = {}) {
  await loadPixelFont()
  const scene = new Scene()
  const screen = { resolution: { width, height }, pixelRatio: 1, contentAreaOffset: { x: 0, y: 0 } }
  scene.engine = { screen } as unknown as Engine
  const hud = new HudSystem(slots, () => project.hud)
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
  return { project, scene, screen, hud, element, graphic, rect, tick, set }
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
    await it('puts ten in a row at most, and fewer, in even rows, where they do not fit', async () => {
      expect(pipColumns(3, 172)).toBe(3)
      expect(pipColumns(20, 172)).toBe(10)
      expect(pipColumns(20, 1000)).toBe(10)
      expect(pipColumns(20, 100)).toBe(5)
      expect(pipColumns(10, 154)).toBe(5)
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

    await drawn('moves off the thing it names and the hero, and only where it lies on them', async () => {
      const { scene, screen, tick, set, rect } = await game()
      Object.assign(screen, { worldToScreenCoordinates: (at: Vector) => at })
      const figure = (x: number, y: number) => {
        const actor = new Actor({ pos: vec(x, y), width: 16, height: 16, color: Color.Red })
        scene.add(actor)
        return actor
      }
      const door = figure(180, 100)
      const hero = figure(180, 84)
      setHudSlot(scene, 'prompt', 'Open', [door, hero])
      set('hearts', { filled: 3, total: 3 })
      tick()
      const free = rect('prompt')
      expect(free.bottom).toBe(640 - 8)

      // The map has moved, and nothing was written.
      door.pos = vec(180, 620)
      hero.pos = vec(180, 604)
      tick()
      const moved = rect('prompt')
      for (const { pos } of [door, hero]) {
        const isBeside = moved.right <= pos.x - 8 || moved.left >= pos.x + 8
        expect(isBeside || moved.bottom <= pos.y - 8 || moved.top >= pos.y + 8).toBe(true)
      }
      expect(moved).not.toStrictEqual(free)
      tick()
      expect(rect('prompt')).toStrictEqual(moved)

      // The same word for another thing goes back to its place.
      setHudSlot(scene, 'prompt', 'Open', [figure(20, 20)])
      tick()
      expect(rect('prompt')).toStrictEqual(free)
    })

    await drawn(
      'stands beside the thing it speaks of, goes along with it, and is at its place without one',
      async () => {
        const near = { ...PROMPT, near: true }
        const { scene, screen, tick, set, rect, project } = await game([near], 1280, 720)
        Object.assign(screen, { worldToScreenCoordinates: (at: Vector) => at })
        const figure = (x: number, y: number) => {
          const actor = new Actor({ pos: vec(x, y), width: 32, height: 32, color: Color.Red })
          scene.add(actor)
          return actor
        }
        const door = figure(400, 300)
        const hero = figure(400, 332)
        setHudSlot(scene, 'prompt', 'Open', [door, hero])
        tick()
        const above = rect('prompt')
        const isAbove = above.bottom <= 284 && above.bottom > 270 && above.left < 400 && above.right > 400
        expect(isAbove).toBe(true)

        // The map scrolls by itself: nothing was written.
        door.pos = vec(500, 300)
        hero.pos = vec(500, 332)
        tick()
        expect([rect('prompt').left - above.left, rect('prompt').top - above.top]).toStrictEqual([100, 0])

        // No room over it: under it, and with the hero there at its side.
        door.pos = vec(500, 20)
        hero.pos = vec(500, 200)
        tick()
        expect(rect('prompt').top >= 36).toBe(true)
        hero.pos = vec(500, 52)
        tick()
        expect(rect('prompt').left >= 516 || rect('prompt').right <= 484).toBe(true)

        door.graphics.isVisible = false
        tick()
        expect(rect('prompt').bottom > 690).toBe(true)

        // A place of the author's stays.
        door.graphics.isVisible = true
        project.hud = { prompt: { anchor: 'bottom' } }
        tick()
        expect(rect('prompt').bottom > 690).toBe(true)
        set('prompt', null)
      },
    )

    await drawn('keeps off the on-screen buttons, at the bottom and in their corner', async () => {
      const sizes = [
        [360, 640],
        [320, 568],
        [780, 360],
        [1280, 800],
      ] as const
      for (const [width, height] of sizes) {
        for (const raise of [0, 72]) {
          const corner: ProjectUi = { hud: { coins: { anchor: 'bottom-right' } } }
          const { scene, tick, set, rect } = await game(ALL, width, height, corner)
          SessionState.set(scene, new TouchControlsComponent(['attack', 'action']))
          if (raise)
            setCoveredAreas(scene.engine, [{ x: width - 110, y: height - raise, width: 98, height: raise - 12 }])
          noteTouch(scene.engine)
          set('prompt', 'Einkaufen')
          set('coins', 12345)
          tick()
          const buttons = sceneTouchLayout(scene)?.buttons ?? []
          expect(buttons.length).toBe(2)
          for (const slot of [rect('prompt'), rect('coins')]) {
            expect(slot.left >= 0 && slot.right <= width && slot.top >= 0 && slot.bottom <= height).toBe(true)
            for (const { x, y, width: w } of buttons) {
              expect(slot.right <= x || slot.left >= x + w || slot.bottom <= y).toBe(true)
            }
          }
        }
      }
    })

    await drawn('makes room at the first touch, and keeps it while the controls are taken', async () => {
      const { scene, tick, set, rect, graphic } = await game(ALL, 360, 640, {
        hud: { coins: { anchor: 'bottom-right' } },
      })
      SessionState.set(scene, new TouchControlsComponent(['action']))
      set('coins', 7)
      tick()
      expect(rect('coins').bottom).toBe(640 - 8)
      noteTouch(scene.engine)
      tick()
      const beside = rect('coins')
      const picture = graphic('coins')
      expect(beside.bottom === 640 - 8 && beside.right === 360 - 8).toBe(false)
      SessionState.set(scene, new ControlLockComponent())
      tick()
      expect(rect('coins')).toStrictEqual(beside)
      expect(graphic('coins')).toBe(picture)
    })

    await drawn('goes under a host toolbar, and back when that is gone', async () => {
      for (const [width, toolbar] of [
        [360, { x: 164, y: 12, width: 184, height: 58 }],
        [1280, { x: 1034, y: 12, width: 234, height: 58 }],
      ] as const) {
        const { scene, tick, set, rect } = await game([{ ...COINS, anchor: 'top-right' }], width, 780)
        set('coins', 120)
        tick()
        const corner = rect('coins')
        setCoveredAreas(scene.engine, [toolbar])
        tick()
        const under = rect('coins')
        expect(under.right).toBe(corner.right)
        expect(under.top >= 70 && under.top <= 78).toBe(true)
        setCoveredAreas(scene.engine, [])
        tick()
        expect(rect('coins')).toStrictEqual(corner)
      }
    })

    await drawn('wraps a row of hearts before a host toolbar', async () => {
      const { scene, tick, set, rect } = await game()
      setCoveredAreas(scene.engine, [{ x: 164, y: 12, width: 184, height: 58 }])
      set('hearts', { filled: 5, total: 5 })
      tick()
      const five = rect('hearts')
      expect(five).toStrictEqual({ left: 8, top: 8, right: 88, bottom: 24 })
      set('hearts', { filled: 10, total: 10 })
      tick()
      expect(rect('hearts')).toStrictEqual({ left: 8, top: 8, right: 88, bottom: 40 })
    })

    await drawn('moves what the host covers into a fixed picture', async () => {
      // 320 × 180 at 3 device pixels in 1080 × 800: 60 left and right, 130 above and below.
      const { scene, tick, set, rect } = await game([{ ...COINS, anchor: 'top-right' }], 1080, 800)
      setPictureSize(scene.engine, { width: 320, height: 180 })
      set('coins', 120)
      tick()
      const picture = scenePicture(scene)
      expect(picture).toMatchObject({ x: 60, y: 130, width: 960, height: 540 })
      const corner = rect('coins')

      // In the border alone it is in nobody's way.
      setCoveredAreas(scene.engine, [{ x: 834, y: 12, width: 234, height: 58 }])
      tick()
      expect(rect('coins')).toStrictEqual(corner)

      setCoveredAreas(scene.engine, [{ x: 834, y: 112, width: 234, height: 100 }])
      tick()
      const under = rect('coins')
      expect(under.right).toBe(corner.right)
      expect(under.top >= 212 && under.top <= 212 + 3 * 3).toBe(true)
    })

    await drawn('lets something claim the corner first and stacks under it', async () => {
      const { scene, tick, set, rect } = await game([{ ...COINS, anchor: 'top-right' }])
      setCoveredAreas(scene.engine, [{ x: 164, y: 12, width: 184, height: 58 }])
      set('coins', 120)
      tick()
      const before = rect('coins')
      const safe = { x: 0, y: 0, width: 360, height: 640 }
      const place = () => placeUi('top-right', { width: 48, height: 48 }, { x: 8, y: 8 }, safe, coveredUi(scene))
      const button = place()
      claimUi(scene, 'pause', button)
      tick()
      // Its own claim and the slot do not push the button about.
      expect(place()).toStrictEqual(button)
      expect(button.y).toBe(72)
      expect(rect('coins').right).toBe(before.right)
      expect(rect('coins').top >= button.y + button.height).toBe(true)
      expect(reservedUi(scene).length).toBe(3)
      claimUi(scene, 'pause', null)
      tick()
      expect(rect('coins')).toStrictEqual(before)
    })

    await drawn('does not draw a word again that comes back', async () => {
      const { tick, set, graphic } = await game()
      const say = (word: string | null) => {
        set('prompt', word)
        tick()
        return graphic('prompt')
      }
      const read = say('Read')
      expect(read).toBeDefined()
      expect(say(null)).toBeUndefined()
      expect(say('Talk') === read).toBe(false)
      expect(say('Read')).toBe(read)
      for (let i = 0; i < 20; i++) say(`word ${i}`)
      expect(say('Read') === read).toBe(false)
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

  await describe("the project's say over the slots", async () => {
    await drawn('takes a hidden slot off the screen, and its place, until it is wanted again', async () => {
      const { project, tick, set, element, rect } = await game()
      set('hearts', { filled: 2, total: 3 })
      set('coins', 5)
      tick()
      const { top } = rect('hearts')
      project.hud = { hearts: { hidden: true } }
      tick()
      expect(element('hearts')).toBeUndefined()
      expect(rect('coins').top).toBe(top)
      set('hearts', { filled: 1, total: 3 })
      tick()
      project.hud = undefined
      tick()
      expect(element('hearts')).toBeDefined()
      expect(rect('coins').top).toBe(rect('hearts').bottom + 2)
    })

    await drawn('draws nothing when a hidden slot is written', async () => {
      const { scene, tick, set, graphic } = await game(ALL, 360, 640, { hud: { hearts: { hidden: true } } })
      set('coins', 5)
      tick()
      const coins = graphic('coins')
      const placed = occupiedUi(scene)
      set('hearts', { filled: 2, total: 3 })
      tick()
      expect(graphic('coins')).toBe(coins)
      expect(occupiedUi(scene)).toBe(placed)
      expect(SessionState.get(scene, HudStateComponent)?.dirty.size).toBe(0)
    })

    await drawn('takes the prompt off the screen for a pause, and nothing else', async () => {
      const { scene, tick, set, element, rect } = await game()
      set('hearts', { filled: 3, total: 3 })
      set('prompt', 'Talk')
      tick()
      const hearts = rect('hearts')
      pauseRun(scene)
      tick()
      expect(element('prompt')).toBeUndefined()
      expect(rect('hearts')).toStrictEqual(hearts)
      tick()
      expect(element('prompt')).toBeUndefined()
      resumeRun(scene)
      tick()
      expect(element('prompt')).toBeDefined()
    })

    await drawn('wraps a line of words on a phone, and has none in a pause', async () => {
      const text = 'To do: Bring the old keeper of the lighthouse a warm blanket'
      const { tick, set, rect, scene, element } = await game([LINE], 360, 640)
      set('line', { icon: 'done', text: 'Done: Go' })
      tick()
      const single = rect('line')
      set('line', { icon: 'done', text })
      tick()
      const { left, right, top, bottom } = rect('line')
      expect(left >= 0 && right <= 360).toBe(true)
      expect(Math.abs(left + right - 360) <= 1).toBe(true)
      expect(bottom - top > single.bottom - single.top).toBe(true)
      pauseRun(scene)
      tick()
      expect(element('line')).toBeUndefined()
      resumeRun(scene)
      tick()
      expect(element('line')).toBeDefined()
      set('line', null)
      tick()
      expect(element('line')).toBeUndefined()
    })

    await drawn('keeps a line of news off the hero, and where it is while it is read', async () => {
      const { scene, screen, tick, set, rect } = await game([{ ...LINE, news: true }], 1280, 720)
      Object.assign(screen, { worldToScreenCoordinates: (at: Vector) => at })
      const hero = new Actor({ pos: vec(640, 30), width: 32, height: 64, color: Color.Red })
      hero.addComponent(new PlayerComponent())
      scene.add(hero)
      set('line', { icon: 'done', text: 'You got a key' })
      tick()
      const read = rect('line')
      expect(read.bottom).toBe(720 - 2 * 8)
      // The hero walks on, under the line too.
      for (const y of [300, 690, 30]) {
        hero.pos = vec(640, y)
        tick()
        expect(rect('line')).toStrictEqual(read)
      }
      // The next one asks anew.
      hero.pos = vec(640, 300)
      set('line', { icon: 'done', text: 'You got a net' })
      tick()
      expect(rect('line').top).toBe(2 * 8)
    })

    await drawn('stacks a moved slot in order where it goes to', async () => {
      const { project, tick, set, rect } = await game()
      set('hearts', { filled: 3, total: 3 })
      set('coins', 5)
      set('prompt', 'Read')
      tick()
      const before = rect('coins').top
      project.hud = { hearts: { anchor: 'top-right' }, coins: { anchor: 'top-right' } }
      tick()
      expect(rect('hearts').right).toBe(360 - 8)
      expect(rect('coins').right).toBe(360 - 8)
      expect(rect('coins').top).toBe(before)
      project.hud = { hearts: { anchor: 'bottom' } }
      tick()
      // `order` decides, then the order the systems declare them in: the prompt is the nearer one here.
      expect(rect('hearts').bottom).toBe(rect('prompt').top - 2)
    })
  })

  await describe('sound captions beside the HUD', async () => {
    await drawn('go under what is in their corner, and back up when it goes', async () => {
      const { project, scene, tick, set, rect } = await game()
      const view = new SoundCueView(scene)
      const caption = () => {
        view.show([{ id: 'step', text: 'Step', age: 0 }], true)
        return scene.world.entityManager.entities.find((e) => e.name === 'sound-cue') as ScreenElement
      }
      expect(caption().pos.y).toBe(8)
      set('hearts', { filled: 3, total: 20 })
      set('coins', 5)
      tick()
      expect(caption().pos.x).toBe(8)
      expect(caption().pos.y).toBe(rect('coins').bottom + 2)
      project.hud = { hearts: { hidden: true }, coins: { anchor: 'top-right' } }
      tick()
      expect(caption().pos.y).toBe(8)
      project.hud = undefined
      tick()
      applyRuntimeMode(scene, false)
      tick()
      expect(caption().pos.y).toBe(8)
      setCoveredAreas(scene.engine, [{ x: 0, y: 0, width: 100, height: 50 }])
      expect(caption().pos.y >= 50).toBe(true)
    })
  })
}
