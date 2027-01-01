/** What becomes of a press: a tap, a drag or nothing. And what a second finger or button does to it. */
import { describe, expect, it } from '@gjsify/unit'
import { type Engine, EventEmitter, PointerButton, PointerType, Scene } from 'excalibur'

import { PausedComponent } from '../components/index.ts'
import { closeMenu, openMenuOverRun } from '../services/menu-state.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { PointerGestureSystem } from './pointer-gesture.system.ts'

const A = { x: 100, y: 100 }
const B = { x: 200, y: 100 }

function touchScreen({ running = false } = {}) {
  const scene = new Scene()
  const currentFramePointerDown = new Map<number, boolean>()
  const pointers = Object.assign(new EventEmitter(), {
    currentFramePointerDown,
    isDown: (id: number) => currentFramePointerDown.get(id) ?? false,
  })
  scene.engine = {
    screen: { resolution: { width: 360, height: 640 }, pixelRatio: 1, contentAreaOffset: { x: 0, y: 0 } },
    input: { pointers },
  } as unknown as Engine
  const events = new EventEmitter<EngineEventMap>()
  const system = new PointerGestureSystem(events)
  scene.world.add(system)
  system.onInitialize(scene.world, scene)
  applyRuntimeMode(scene, running)

  const heard: string[] = []
  let panned = 0
  events.on(EngineEvent.POINTER_TAP, () => heard.push('tap'))
  events.on(EngineEvent.POINTER_RIGHT_TAP, () => heard.push('right tap'))
  events.on(EngineEvent.POINTER_DRAG_START, () => heard.push('start'))
  events.on(EngineEvent.POINTER_DRAG_MOVE, ({ deltaY }) => {
    panned += deltaY
  })
  events.on(EngineEvent.POINTER_DRAG_END, ({ cancelled }) => heard.push(cancelled ? 'cancelled' : 'end'))
  const send = (type: 'down' | 'move' | 'up' | 'cancel', pointerId: number, at: { x: number; y: number }) => {
    if (type !== 'move') currentFramePointerDown.set(pointerId, type === 'down')
    pointers.emit(type, { pointerId, pointerType: PointerType.Touch, screenPos: at } as never)
  }
  const mouse = (type: 'down' | 'move' | 'up', button: PointerButton, at: { x: number; y: number }) => {
    if (type !== 'move') currentFramePointerDown.set(MOUSE, type === 'down')
    pointers.emit(type, { pointerId: MOUSE, pointerType: PointerType.Mouse, button, screenPos: at } as never)
  }
  const hold = () => events.emit(EngineEvent.POINTER_LONG_PRESS, { screenPos: A })
  /** Without a word to the gestures. */
  const lift = (pointerId: number) => currentFramePointerDown.set(pointerId, false)
  return { send, lift, mouse, hold, heard, panned: () => panned, scene }
}
const MOUSE = 9

const below = (at: { x: number; y: number }, by: number) => ({ x: at.x, y: at.y + by })

export default async () => {
  await describe('PointerGestureSystem and a second finger in the editor', async () => {
    await it('leaves the map to the pinch when both fingers move', async () => {
      const { send, heard, panned } = touchScreen()
      send('down', 0, A)
      send('down', 1, B)
      send('move', 0, below(A, 50))
      send('move', 1, below(B, 50))
      send('up', 0, below(A, 50))
      send('up', 1, below(B, 50))
      expect(heard).toStrictEqual([])
      expect(panned()).toBe(0)
    })

    await it('cancels the drag that was under way', async () => {
      const { send, heard, panned } = touchScreen()
      send('down', 0, A)
      send('move', 0, below(A, 20))
      send('down', 1, B)
      send('move', 0, below(A, 70))
      send('up', 0, below(A, 70))
      expect(heard).toStrictEqual(['start', 'cancelled'])
      expect(panned()).toBe(20)
    })

    await it('makes no tap of a two-finger tap', async () => {
      const { send, heard } = touchScreen()
      send('down', 0, A)
      send('down', 1, B)
      send('up', 1, B)
      send('up', 0, A)
      expect(heard).toStrictEqual([])
    })

    await it('begins none with a finger that joins one left over from a pinch', async () => {
      const { send, heard } = touchScreen()
      send('down', 0, A)
      send('down', 1, B)
      send('up', 0, A)
      send('down', 0, A)
      send('move', 0, below(A, 50))
      send('move', 1, below(B, 50))
      send('up', 0, below(A, 50))
      send('up', 1, below(B, 50))
      expect(heard).toStrictEqual([])
    })

    await it('hears a finger that comes down alone afterwards', async () => {
      const { send, heard, panned } = touchScreen()
      send('down', 0, A)
      send('down', 1, B)
      send('up', 0, A)
      send('up', 1, B)
      send('down', 0, A)
      send('move', 0, below(A, 50))
      send('up', 0, below(A, 50))
      expect(heard).toStrictEqual(['start', 'end'])
      expect(panned()).toBe(50)
    })
  })

  await describe('PointerGestureSystem and a drag that is over within one frame', async () => {
    for (const running of [false, true]) {
      await it(`is no tap where it began (running: ${running})`, async () => {
        const { send, heard, panned } = touchScreen({ running })
        send('down', 0, A)
        // Excalibur hands out every "up" of a frame before every "move".
        send('up', 0, below(A, 50))
        send('move', 0, below(A, 50))
        expect(heard).toStrictEqual(['start', 'end'])
        expect(panned()).toBe(50)
      })

      await it(`goes to where the finger left (running: ${running})`, async () => {
        const { send, heard, panned } = touchScreen({ running })
        send('down', 0, A)
        send('move', 0, below(A, 30))
        send('up', 0, below(A, 50))
        send('move', 0, below(A, 50))
        expect(heard).toStrictEqual(['start', 'end'])
        expect(panned()).toBe(50)
      })
    }

    for (const [running, by, is] of [
      [true, 24, 'tap'],
      [true, 25, 'drag'],
      [false, 5, 'tap'],
      [false, 6, 'drag'],
    ] as const) {
      await it(`takes ${by} pixels of a finger for a ${is} (running: ${running})`, async () => {
        const { send, heard } = touchScreen({ running })
        send('down', 0, A)
        send('move', 0, below(A, by))
        send('up', 0, below(A, by))
        expect(heard).toStrictEqual(is === 'tap' ? ['tap'] : ['start', 'end'])
      })
    }

    await it('leaves a finger that only trembles a tap', async () => {
      const { send, heard } = touchScreen()
      send('down', 0, A)
      send('up', 0, below(A, 2))
      send('move', 0, below(A, 2))
      expect(heard).toStrictEqual(['tap'])
    })
  })

  await describe('PointerGestureSystem and a second finger in a run', async () => {
    await it('goes on with the first', async () => {
      const { send, heard, panned } = touchScreen({ running: true })
      send('down', 0, A)
      send('down', 1, B)
      send('move', 0, below(A, 50))
      send('up', 0, below(A, 50))
      expect(heard).toStrictEqual(['start', 'end'])
      expect(panned()).toBe(50)
    })

    await it('hears the second once the first is gone, though nobody heard it lift', async () => {
      const { send, lift, heard } = touchScreen({ running: true })
      send('down', 0, A)
      lift(0)
      send('down', 1, B)
      send('up', 1, B)
      expect(heard).toStrictEqual(['tap'])
    })
  })

  await describe('PointerGestureSystem and the buttons of a mouse', async () => {
    const { Left, Middle, Right } = PointerButton
    for (const [running, button, is] of [
      [false, Left, ['tap']],
      [false, Right, ['right tap']],
      [true, Right, ['tap']],
      [false, Middle, []],
      [true, Middle, []],
    ] as const) {
      await it(`hears ${is[0] ?? 'nothing'} of a click with ${button} (running: ${running})`, async () => {
        const { mouse, heard } = touchScreen({ running })
        mouse('down', button, A)
        mouse('up', button, A)
        expect(heard).toStrictEqual([...is])
      })
    }

    await it('gives up what one button began when another one is pressed', async () => {
      const { mouse, heard } = touchScreen()
      mouse('down', Left, A)
      mouse('move', Left, below(A, 20))
      mouse('down', Right, below(A, 20))
      mouse('up', Right, below(A, 20))
      expect(heard).toStrictEqual(['start', 'cancelled'])
    })

    await it('begins anew with the same button, whose release was never heard', async () => {
      const { mouse, heard, panned } = touchScreen()
      mouse('down', Left, A)
      mouse('down', Left, B)
      mouse('move', Left, below(B, 20))
      mouse('up', Left, below(B, 20))
      expect(heard).toStrictEqual(['start', 'end'])
      expect(panned()).toBe(20)
    })

    await it('takes over from a finger that seems to be down, for it makes no pinch', async () => {
      const { send, mouse, heard } = touchScreen()
      send('down', 0, A)
      mouse('down', Left, B)
      mouse('up', Left, B)
      expect(heard).toStrictEqual(['tap'])
    })
  })

  await describe('PointerGestureSystem and a press that is given up', async () => {
    await it('says so of a finger that was held and did not move, and of no other', async () => {
      for (const isHeld of [true, false]) {
        const { send, hold, heard } = touchScreen()
        send('down', 0, A)
        if (isHeld) hold()
        send('down', 1, B)
        expect(heard).toStrictEqual(isHeld ? ['cancelled'] : [])
      }
    })

    await it('is not given up because another finger was lost', async () => {
      const { send, heard } = touchScreen({ running: true })
      send('down', 0, A)
      send('down', 1, B)
      send('cancel', 1, B)
      send('up', 0, A)
      expect(heard).toStrictEqual(['tap'])
    })

    await it('hears nothing more of it in a run that is paused, and nothing new', async () => {
      const { send, heard, scene } = touchScreen({ running: true })
      send('down', 0, A)
      send('move', 0, below(A, 50))
      SessionState.set(scene, new PausedComponent())
      send('up', 0, below(A, 50))
      send('down', 0, A)
      send('up', 0, A)
      expect(heard).toStrictEqual(['start', 'cancelled'])
    })

    await it('goes on through a pause while somebody builds', async () => {
      const { send, heard, scene } = touchScreen()
      send('down', 0, A)
      send('move', 0, below(A, 20))
      SessionState.set(scene, new PausedComponent())
      send('up', 0, below(A, 20))
      expect(heard).toStrictEqual(['start', 'end'])
    })

    await it('makes no tap of a finger that was down as a menu over the run opened or closed', async () => {
      const { send, heard, scene } = touchScreen({ running: true })
      send('down', 0, A)
      openMenuOverRun(scene, { id: 'bag', title: 'Bag', rows: [], cursor: 0 } as never)
      send('up', 0, A)
      send('down', 0, A)
      closeMenu(scene)
      send('up', 0, A)
      expect(heard).toStrictEqual([])
    })
  })
}
