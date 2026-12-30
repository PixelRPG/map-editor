/** Fingers on the on-screen controls become the player's input, and leave none behind. */
import { describe, expect, it } from '@gjsify/unit'
import {
  Actor,
  Color,
  type Component,
  type Engine,
  EventEmitter,
  PointerType,
  Scene,
  ScreenElement,
  type Vector,
  vec,
} from 'excalibur'

import {
  ControlLockComponent,
  HudStateComponent,
  PlayerComponent,
  TileTransformComponent,
  TriggerComponent,
} from '../components/index.ts'
import { combatActionGameSystem } from '../game-systems/specs/combat-action.ts'
import { coreGameSystem } from '../game-systems/specs/core.ts'
import { enterFrame, enterStep } from '../services/frame-steps.ts'
import { setPictureSize } from '../services/game-picture.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { noteKeyboard, watchHands } from '../services/keyboard-seen.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { claimedUi, scenePicture } from '../services/scene-ui.ts'
import { setCoveredAreas } from '../services/covered-areas.ts'
import { noteTouch, noteTouchscreen, sceneTouchLayout, watchTouch } from '../services/scene-touch.ts'
import type { UiRect } from '../services/ui-anchor.ts'
import type { TouchVerb } from '../services/touch-layout.ts'
import { WALK_HINT_SLOT } from '../services/walk-hint.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { bareHero, steeringOf } from '../utils/heroes.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { ACTION_PROMPT_SLOT } from './action-prompt.system.ts'
import { InputSystem } from './input.system.ts'
import { PICTURE_BORDER_Z } from './picture-border.system.ts'
import { PointerGestureSystem } from './pointer-gesture.system.ts'
import { TouchControlSystem } from './touch-control.system.ts'

const STICK = { x: 70, y: 560 }
const FREE = { x: 180, y: 120 }

/** A run on a 360×640 phone somebody has touched before. */
function run({ touchedBefore = true, watched = false } = {}) {
  const scene = new Scene()
  const pointers = Object.assign(new EventEmitter(), { isDown: (id: number) => fingers.has(id) })
  const fingers = new Set<number>()
  scene.engine = {
    screen: {
      resolution: { width: 360, height: 640 },
      pixelRatio: 1,
      contentAreaOffset: { x: 0, y: 0 },
      screenToWorldCoordinates: (at: Vector) => at,
    },
    input: { pointers, keyboard: Object.assign(new EventEmitter(), { isHeld: () => false }) },
  } as unknown as Engine
  // As the engine does, before there is any system.
  if (watched) {
    watchTouch(scene.engine)
    watchHands(scene.engine)
  }
  const events = new EventEmitter<EngineEventMap>()
  const systems = [
    new PointerGestureSystem(events),
    new TouchControlSystem(
      [...(coreGameSystem.touchButtons ?? []), ...(combatActionGameSystem.touchButtons ?? [])],
      undefined,
      undefined,
      events,
      () => ({ width: 16, height: 16 }),
    ),
    new InputSystem(),
  ]
  scene.world.add(bareHero())
  for (const system of systems) {
    scene.world.add(system)
    system.onInitialize(scene.world, scene)
  }
  applyRuntimeMode(scene, true)
  if (touchedBefore) noteTouch(scene.engine)

  const taps: { x: number; y: number }[] = []
  events.on(EngineEvent.POINTER_TAP, ({ screenPos }) => taps.push(screenPos))
  const send = (type: string, pointerId: number, at = FREE, pointerType = PointerType.Touch, timeStamp?: number) => {
    if (type === 'down') fingers.add(pointerId)
    if (type === 'up' || type === 'cancel') fingers.delete(pointerId)
    pointers.emit(type, { pointerId, pointerType, screenPos: at, nativeEvent: { timeStamp } } as never)
  }
  const middle = (verb: TouchVerb) => {
    const { x, y, width, height } = sceneTouchLayout(scene)!.buttons.find((button) => button.verb === verb)!
    return { x: x + width / 2, y: y + height / 2 }
  }
  const tick = () => {
    for (const system of systems) system.onUpdate(16)
    const { moveX, moveY, actionHeld, attackHeld } = steeringOf(scene)!
    return { moveX, moveY, actionHeld, attackHeld }
  }
  const visible = () =>
    scene.world.entityManager.entities
      .filter((e) => e.name.startsWith('touch-') && e.isActive)
      .filter((e) => (e as unknown as { graphics: { isVisible: boolean } }).graphics.isVisible)
      .map((e) => e.name)
      .sort()
  return { scene, send, middle, tick, taps, visible, systems }
}

const overlap = (a: UiRect, b: UiRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const NEUTRAL = { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }

export default async () => {
  await describe('PointerGestureSystem beside the controls', async () => {
    await it('takes no tap from a control, and one from a second finger beside a thumb on the stick', async () => {
      const { send, middle, taps } = run()
      send('down', 0, STICK)
      send('down', 1, middle('action'))
      send('up', 1, middle('action'))
      expect(taps).toStrictEqual([])
      send('down', 1, FREE)
      send('up', 1, FREE)
      expect(taps).toStrictEqual([FREE])
    })

    await it('takes a tap anywhere while the controls are taken', async () => {
      const { scene, send, middle, taps } = run()
      const button = middle('attack')
      SessionState.set(scene, new ControlLockComponent())
      send('down', 3, button)
      send('up', 3, button)
      expect(taps).toStrictEqual([button])
    })

    await it('hears a finger after a mouse has taken the first pointer', async () => {
      const { send, taps } = run()
      send('move', 0, FREE, PointerType.Mouse)
      send('down', 1, FREE)
      send('up', 1, FREE)
      expect(taps).toStrictEqual([FREE])
    })
  })

  // Node has no canvas to draw the controls on: they are checked in the GJS run.
  if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d')) return

  await describe('TouchControlSystem', async () => {
    await it('steers with one finger while another attacks', async () => {
      const { send, middle, tick } = run()
      send('down', 0, STICK)
      send('move', 0, { x: STICK.x + 40, y: STICK.y })
      send('down', 1, middle('attack'))
      expect(tick()).toStrictEqual({ moveX: 1, moveY: 0, actionHeld: false, attackHeld: true })
      send('up', 1, middle('attack'))
      expect(tick()).toStrictEqual({ moveX: 1, moveY: 0, actionHeld: false, attackHeld: false })
      send('down', 2, middle('action'))
      send('up', 0, STICK)
      expect(tick()).toStrictEqual({ ...NEUTRAL, actionHeld: true })
    })

    await it('takes a short tap for no step, also where the stick stands beside the finger', async () => {
      const { send, tick } = run()
      const [edge, middleOfPage] = [
        { x: 4, y: 636 },
        { x: 180, y: 400 },
      ]
      for (const at of [edge, middleOfPage, STICK]) {
        send('down', 0, at)
        for (let i = 0; i < 9; i++) expect(tick()).toStrictEqual(NEUTRAL)
        send('up', 0, at)
        expect(tick()).toStrictEqual(NEUTRAL)
      }
      // A finger that stays steers, and one that moves does at once.
      send('down', 0, edge)
      for (let i = 0; i < 13; i++) tick()
      expect(tick().moveX < 0).toBe(true)
      send('up', 0, edge)
      tick()
      send('down', 0, STICK)
      send('move', 0, { x: STICK.x + 14, y: STICK.y })
      expect(tick().moveX).toBe(1)
    })

    await it('takes a tap where the stick would come up for one on the ground, and a push for none', async () => {
      const { send, tick, taps } = run()
      const hold = (frames: number, to = STICK, end = 'up') => {
        taps.length = 0
        send('down', 0, STICK)
        send('move', 0, to)
        for (let i = 0; i < frames; i++) tick()
        send(end, 0, to)
        tick()
        return taps
      }
      expect(hold(3)).toStrictEqual([STICK])
      // A small child is slower.
      expect(hold(22)).toStrictEqual([STICK])
      expect(hold(40)).toStrictEqual([])
      expect(hold(3, { x: STICK.x + 20, y: STICK.y })).toStrictEqual([])
      expect(hold(3, STICK, 'cancel')).toStrictEqual([])
    })

    await it('leaves the ground where the stick would come up to a mouse beside the fingers', async () => {
      const { send, middle, tick, taps } = run()
      send('down', 1, STICK, PointerType.Mouse)
      tick()
      send('up', 1, STICK, PointerType.Mouse)
      expect(taps).toStrictEqual([STICK])
      send('down', 1, middle('attack'), PointerType.Mouse)
      send('up', 1, middle('attack'), PointerType.Mouse)
      expect(taps.length).toBe(1)
    })

    await it('shows the stick before it is used, while the player reads how one walks', async () => {
      const { scene, send, tick, visible } = run()
      const stick = ['touch-stick-base', 'touch-stick-knob']
      tick()
      expect(visible().filter((name) => stick.includes(name))).toStrictEqual([])
      SessionState.set(scene, new HudStateComponent())
      setHudSlot(scene, WALK_HINT_SLOT, { text: 'Push it' })
      expect(tick()).toStrictEqual(NEUTRAL)
      expect(visible().filter((name) => stick.includes(name))).toStrictEqual(stick)
      // Whatever else is said on the screen keeps off it.
      expect(claimedUi(scene).has('stick')).toBe(true)
      // The finger does not have to hit it.
      send('down', 0, STICK)
      send('move', 0, { x: STICK.x + 40, y: STICK.y })
      expect(tick().moveX).toBe(1)
      setHudSlot(scene, WALK_HINT_SLOT, null)
      tick()
      expect(claimedUi(scene).has('stick')).toBe(false)
    })

    await it('does not wait with the stick while the words are about the keys', async () => {
      const { scene, tick, visible } = run()
      SessionState.set(scene, new HudStateComponent())
      setHudSlot(scene, WALK_HINT_SLOT, { text: 'Press a key' })
      noteKeyboard(scene.engine)
      tick()
      expect(visible()).not.toContain('touch-stick-base')
    })

    await it('lets go of a button its finger slides off, and takes it back', async () => {
      const { send, middle, tick } = run()
      send('down', 0, middle('attack'))
      expect(tick().attackHeld).toBe(true)
      send('move', 0, FREE)
      expect(tick().attackHeld).toBe(false)
      send('move', 0, middle('attack'))
      expect(tick().attackHeld).toBe(true)
      send('cancel', 0)
      expect(tick()).toStrictEqual(NEUTRAL)
    })

    await it('counts a tap that began and ended between two frames, once', async () => {
      const { send, middle, tick } = run()
      send('down', 0, middle('action'))
      send('up', 0, middle('action'))
      expect(tick().actionHeld).toBe(true)
      expect(tick().actionHeld).toBe(false)
    })

    await it('moves the stick in the steps of a long frame a thumb was on it, however short', async () => {
      const { scene, send, tick } = run()
      const right = { x: STICK.x + 40, y: STICK.y }
      const touch = PointerType.Touch
      const frame = (endMs: number, count = 4) => {
        enterFrame(scene.engine, endMs, 100)
        return Array.from({ length: count }, (_, index) => {
          enterStep(scene.engine, index, count)
          // Excalibur hands the events out in the first step, the moves last.
          if (index === 0) for (const event of events.splice(0)) send(...event)
          return tick().moveX
        })
      }
      const events: Parameters<typeof send>[] = [
        ['down', 0, STICK, touch, 1030],
        ['up', 0, right, touch, 1080],
        ['move', 0, right, touch, 1035],
      ]
      expect(frame(1100)).toStrictEqual([0, 1, 1, 0])
      // All at the very end: the step it is due comes with the next frame, and that one lifts it.
      events.push(['down', 0, STICK, touch, 1199], ['up', 0, right, touch, 1199.5], ['move', 0, right, touch, 1199.2])
      expect(frame(1200)).toStrictEqual([0, 0, 0, 1])
      expect(frame(1217, 1)).toStrictEqual([0])
    })

    await it('takes a push for one and for no tap, also where a frame is one step', async () => {
      const { scene, send, tick, taps } = run()
      const right = { x: STICK.x + 40, y: STICK.y }
      const touch = PointerType.Touch
      const frame = (endMs: number, ...events: Parameters<typeof send>[]) => {
        enterFrame(scene.engine, endMs, 16)
        enterStep(scene.engine, 0, 1)
        for (const event of events) send(...event)
        return tick().moveX
      }
      // The page stood still for longer than a frame counts, and Excalibur hands out the moves last.
      const all = frame(
        3000,
        ['down', 0, STICK, touch, 1500],
        ['up', 0, right, touch, 1560],
        ['move', 0, right, touch, 1510],
      )
      expect([all, frame(3016), frame(3032)]).toStrictEqual([1, 0, 0])
      // The finger was down before, and moves and leaves in the same frame.
      expect(frame(3048, ['down', 0, STICK, touch, 3040])).toBe(0)
      expect(frame(3064, ['up', 0, right, touch, 3062], ['move', 0, right, touch, 3055])).toBe(0)
      expect(frame(3080)).toBe(0)
      // All in one millisecond, as the browser tells it.
      frame(3096, ['down', 0, STICK, touch, 3090], ['up', 0, right, touch, 3090], ['move', 0, right, touch, 3090])
      frame(3112)
      expect(taps).toStrictEqual([])
    })

    await it('lifts a finger also when every frame is cut off after its first step', async () => {
      const { scene, send, tick } = run()
      const right = { x: STICK.x + 40, y: STICK.y }
      const touch = PointerType.Touch
      const cutOff = (endMs: number, ...events: Parameters<typeof send>[]) => {
        enterFrame(scene.engine, endMs, 250)
        enterStep(scene.engine, 0, 10)
        for (const event of events) send(...event)
        return tick().moveX
      }
      const push = (fromMs: number): Parameters<typeof send>[] => [
        ['down', 0, STICK, touch, fromMs],
        ['up', 0, right, touch, fromMs + 60],
        ['move', 0, right, touch, fromMs + 5],
      ]
      expect(cutOff(1250, ...push(1000))).toBe(1)
      expect(cutOff(1500)).toBe(0)
      expect(cutOff(1750)).toBe(0)
      expect(cutOff(2000, ...push(1750))).toBe(1)
      expect(cutOff(2250)).toBe(0)
    })

    await it('takes two short pushes within one long frame for two', async () => {
      const { scene, send, tick } = run()
      const right = { x: STICK.x + 40, y: STICK.y }
      const touch = PointerType.Touch
      enterFrame(scene.engine, 1250, 250)
      const moves = Array.from({ length: 10 }, (_, index) => {
        enterStep(scene.engine, index, 10)
        if (index === 0) {
          send('down', 0, STICK, touch, 1030)
          send('down', 1, STICK, touch, 1062)
          send('up', 0, right, touch, 1060)
          send('up', 1, right, touch, 1110)
          send('move', 0, right, touch, 1031)
          send('move', 1, right, touch, 1063)
        }
        return tick().moveX
      })
      expect(moves).toStrictEqual([0, 1, 0, 1, 0, 0, 0, 0, 0, 0])
    })

    await it('lets go when the controls are taken, until a finger comes down again', async () => {
      const { scene, send, middle, tick, visible } = run()
      send('down', 0, STICK)
      send('move', 0, { x: STICK.x, y: STICK.y - 40 })
      send('down', 1, middle('attack'))
      tick()
      const held = middle('attack')
      SessionState.set(scene, new ControlLockComponent())
      expect(tick()).toStrictEqual(NEUTRAL)
      expect(visible()).toStrictEqual(['touch-pause'])
      SessionState.unset(scene, ControlLockComponent)
      send('move', 0, { x: STICK.x, y: STICK.y - 41 })
      send('move', 1, held)
      expect(tick()).toStrictEqual(NEUTRAL)
      send('up', 1, held)
      tick()
      send('down', 1, held)
      expect(tick().attackHeld).toBe(true)
    })

    await it('lets go at the end of the run, and is off the screen in the editor', async () => {
      const { scene, send, middle, tick, visible } = run()
      send('down', 0, STICK)
      send('move', 0, { x: STICK.x + 40, y: STICK.y })
      send('down', 1, middle('action'))
      tick()
      expect(visible().length).toBe(5)
      applyRuntimeMode(scene, false)
      expect(visible()).toStrictEqual([])
      expect(sceneTouchLayout(scene)).toBe(null)
      applyRuntimeMode(scene, true)
      expect(tick()).toStrictEqual(NEUTRAL)
    })

    await it('stays above a button the host has in its corner', async () => {
      const { scene, middle } = run()
      const before = middle('attack')
      setCoveredAreas(scene.engine, [{ x: 260, y: 640 - 50, width: 88, height: 38 }])
      expect(before.y - middle('attack').y).toBe(50)
      expect(middle('attack').x).toBe(before.x)
    })

    await it('name no key any more once a finger is back', async () => {
      const { scene, send, tick, visible } = run()
      await loadPixelFont()
      watchHands(scene.engine)
      const named = () => {
        tick()
        return visible().some((name) => name.startsWith('touch-key'))
      }
      scene.engine.input.keyboard.emit('press' as never, {} as never)
      expect(named()).toBe(true)
      send('down', 2)
      expect(named()).toBe(false)
      scene.engine.input.keyboard.emit('press' as never, {} as never)
      expect(named()).toBe(true)
    })

    await it('name their keys beside them once a key was used, clear of each other, and are quiet on a phone', async () => {
      const { scene, tick, visible, systems } = run()
      await loadPixelFont()
      tick()
      expect(visible().some((name) => name.startsWith('touch-key'))).toBe(false)
      noteKeyboard(scene.engine)
      tick()
      expect(visible().filter((name) => name.startsWith('touch-key'))).toStrictEqual([
        'touch-key-action',
        'touch-key-attack',
      ])
      const rects = () =>
        scene.world.entityManager.entities
          .filter((e): e is ScreenElement => e instanceof ScreenElement && e.name.startsWith('touch-key') && e.isActive)
          .map(({ name, pos, graphics }) => ({
            name,
            x: pos.x,
            y: pos.y,
            width: graphics.current?.width ?? 0,
            height: graphics.current?.height ?? 0,
          }))
      const buttons = sceneTouchLayout(scene)!.buttons
      for (const [i, tag] of rects().entries()) {
        expect(tag.x >= 0 && tag.x + tag.width <= 360).toBe(true)
        for (const other of [...buttons, ...rects().filter((_, j) => j !== i)]) expect(overlap(tag, other)).toBe(false)
      }
      const actionWidth = () => rects().find(({ name }) => name === 'touch-key-action')?.width ?? 0
      const english = actionWidth()
      for (const system of systems) if (system instanceof TouchControlSystem) system.setLocale('de')
      tick()
      expect(actionWidth() > english).toBe(true)
      SessionState.set(scene, new ControlLockComponent())
      tick()
      expect(visible().some((name) => name.startsWith('touch-key'))).toBe(false)
    })

    await it('name their keys as big as before beside a fixed picture', async () => {
      const { scene, tick } = run()
      await loadPixelFont()
      noteKeyboard(scene.engine)
      const height = () =>
        scene.world.entityManager.entities.find(
          (e): e is ScreenElement => e instanceof ScreenElement && e.name === 'touch-key-action' && e.isActive,
        )?.graphics.current?.height
      tick()
      const before = height()
      setPictureSize(scene.engine, { width: 100, height: 100 })
      tick()
      expect(before).toBeGreaterThan(0)
      expect(height()).toBe(before)
    })

    await it('is the pause button alone for a mouse', async () => {
      const { scene, send, tick, visible } = run({ touchedBefore: false })
      send('down', 0, STICK, PointerType.Mouse)
      send('move', 0, { x: STICK.x + 40, y: STICK.y }, PointerType.Mouse)
      expect(tick()).toStrictEqual(NEUTRAL)
      expect(visible()).toStrictEqual(['touch-pause'])
      noteTouch(scene.engine)
      tick()
      expect(visible()).toStrictEqual(['touch-action', 'touch-attack', 'touch-pause'])
    })
  })

  await describe('a mouse beside a touch screen', async () => {
    const BUTTONS = ['touch-action', 'touch-attack']
    const buttons = (names: string[]) => names.filter((name) => BUTTONS.includes(name))
    const game = () => {
      const played = run({ watched: true })
      played.tick()
      return played
    }

    await it('takes the buttons off the map, and the next finger brings them back', async () => {
      const { send, tick, visible } = game()
      expect(buttons(visible())).toStrictEqual(BUTTONS)
      send('move', 1, { x: 100, y: 100 }, PointerType.Mouse)
      tick()
      // So far it only lies there: a browser reports that too.
      expect(buttons(visible())).toStrictEqual(BUTTONS)
      send('move', 1, { x: 110, y: 100 }, PointerType.Mouse)
      tick()
      expect([buttons(visible()), visible().includes('touch-pause')]).toStrictEqual([[], true])
      send('down', 2)
      tick()
      expect(buttons(visible())).toStrictEqual(BUTTONS)
    })

    await it('walks to what lay under a button with its first click', async () => {
      const { send, middle, taps, tick } = game()
      const under = middle('action')
      send('down', 1, under, PointerType.Mouse)
      send('up', 1, under, PointerType.Mouse)
      expect([taps, tick()]).toStrictEqual([[under], NEUTRAL])
    })

    await it('leaves a finger on the stick alone, and no step behind when it takes over', async () => {
      const { send, tick, visible } = game()
      send('down', 2, STICK)
      send('move', 2, { x: STICK.x + 40, y: STICK.y })
      send('move', 1, { x: 100, y: 100 }, PointerType.Mouse)
      send('move', 1, { x: 200, y: 100 }, PointerType.Mouse)
      expect([tick().moveX, buttons(visible())]).toStrictEqual([1, BUTTONS])
      send('up', 2, { x: STICK.x + 40, y: STICK.y })
      send('move', 1, { x: 300, y: 100 }, PointerType.Mouse)
      expect(tick()).toStrictEqual(NEUTRAL)
    })

    await it('and keys need no buttons where nobody has put a finger yet', async () => {
      const { scene, tick, visible } = run({ touchedBefore: false })
      noteTouchscreen(scene.engine)
      tick()
      expect(buttons(visible())).toStrictEqual(BUTTONS)
      noteKeyboard(scene.engine)
      tick()
      expect(buttons(visible())).toStrictEqual([])
    })
  })

  await describe('a button over somebody', async () => {
    await it('hands the finger on to whoever is under it, while it has nothing to do itself', async () => {
      const { scene, taps, send, middle, tick } = run()
      Object.assign(scene.engine.screen, { worldToScreenCoordinates: (at: Vector) => at })
      const place = middle('action')
      const press = (verb: TouchVerb) => {
        const at = middle(verb)
        send('down', 0, at)
        const { actionHeld, attackHeld } = tick()
        send('up', 0, at)
        tick()
        return [actionHeld, attackHeld, taps.splice(0)]
      }
      const stand = (...components: Component[]) => {
        const actor = new Actor({ pos: vec(place.x, place.y), width: 16, height: 16, color: Color.Red })
        for (const component of components) actor.addComponent(component)
        scene.add(actor)
        tick()
        return actor
      }
      // The hero alone is nobody to go to.
      stand(new PlayerComponent())
      expect(press('action')).toStrictEqual([true, false, []])
      const granny = stand(new TriggerComponent('action-button'))
      expect(press('action')).toStrictEqual([false, false, [{ x: place.x, y: place.y }]])
      expect(press('attack')).toStrictEqual([false, true, []])
      setHudSlot(scene, ACTION_PROMPT_SLOT, 'Talk')
      expect(press('action')).toStrictEqual([true, false, []])
      setHudSlot(scene, ACTION_PROMPT_SLOT, null)
      granny.pos = vec(20, 20)
      expect(press('action')).toStrictEqual([true, false, []])
    })

    await it('hands it on to a way out without a picture, too', async () => {
      const { scene, taps, send, middle, tick } = run()
      Object.assign(scene.engine.screen, { worldToScreenCoordinates: (at: Vector) => at })
      const place = middle('action')
      const wayOut = new Actor({ pos: vec(place.x, place.y) })
      wayOut.addComponent(new TriggerComponent('walk-onto'))
      const [tileX, tileY] = [Math.floor(place.x / 16), Math.floor(place.y / 16)]
      wayOut.addComponent(new TileTransformComponent(tileX, tileY, 'ground'))
      scene.add(wayOut)
      tick()
      send('down', 0, place)
      expect([tick().actionHeld, taps]).toStrictEqual([false, [{ x: place.x, y: place.y }]])
    })

    await it('fades without a jump, stays where it is and works, and comes back', async () => {
      const { scene, send, middle, tick } = run()
      Object.assign(scene.engine.screen, { worldToScreenCoordinates: (at: Vector) => at })
      const granny = new Actor({ pos: vec(20, 20), width: 16, height: 16, color: Color.Red })
      granny.addComponent(new TriggerComponent('action-button'))
      const tree = new Actor({ pos: vec(20, 20), width: 16, height: 16, color: Color.Red })
      for (const actor of [granny, tree]) scene.add(actor)
      const button = (verb: TouchVerb) =>
        scene.world.entityManager.entities.find((e) => e.name === `touch-${verb}`) as ScreenElement
      const shown = () => (['action', 'attack'] as const).map((verb) => button(verb).graphics.opacity)
      const frames = (times: number) => Array.from({ length: times }, () => (tick(), shown()[0]))
      const place = middle('action')
      tree.pos = vec(place.x, place.y)
      frames(30)
      expect(shown()).toStrictEqual([1, 1])
      const before = button('action').pos.clone()

      granny.pos = vec(place.x, place.y)
      const fading = frames(30)
      expect(fading.every((opacity, i) => i === 0 || Math.abs(opacity - fading[i - 1]) < 0.1)).toBe(true)
      expect(shown()[0] > 0.3 && shown()[0] < 0.6).toBe(true)
      expect(shown()[1]).toBe(1)
      expect(button('action').pos.equals(before)).toBe(true)
      setHudSlot(scene, ACTION_PROMPT_SLOT, 'Talk')
      send('down', 0, place)
      expect(tick().actionHeld).toBe(true)
      send('up', 0, place)
      tick()

      granny.pos = vec(20, 20)
      frames(30)
      expect(shown()).toStrictEqual([1, 1])
    })
  })

  await describe('the controls beside a fixed picture', async () => {
    await it('stay in the corners of the device, under the picture and over its border', async () => {
      const { scene, tick } = run()
      const before = sceneTouchLayout(scene)!.buttons
      setPictureSize(scene.engine, { width: 320, height: 180 })
      tick()
      const { buttons } = sceneTouchLayout(scene)!
      expect(buttons).toStrictEqual(before)
      const picture = scenePicture(scene)!
      expect(buttons.every(({ y }) => y >= picture.y + picture.height)).toBe(true)
      const drawn = scene.world.entityManager.entities.filter((e) => e.name.startsWith('touch-') && e.isActive)
      expect(drawn.length).toBeGreaterThan(0)
      expect(drawn.every((e) => (e as unknown as { z: number }).z > PICTURE_BORDER_Z)).toBe(true)
    })
  })
}
