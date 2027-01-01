/** A hand on the canvas of a played project: what it does goes through Excalibur's own receiver, as from a real mouse or finger. */

import {
  type Engine as ExcaliburEngine,
  GlobalCoordinates,
  PointerButton,
  PointerEvent,
  PointerEventReceiver,
  PointerType,
  type Vector,
  vec,
  WheelDeltaMode,
  WheelEvent,
} from 'excalibur'
import type { Engine } from '../engine.ts'

type Kind = 'down' | 'move' | 'up'
export type Point = readonly [x: number, y: number]

/** What of the camera a frame of the app does and the rig, which is put together by hand, leaves out. */
interface CameraOfFrames {
  readonly camera: { beforeFrame(elapsedMs: number): void }
  readonly heroFollow: { tick(): void }
  readonly assistant: { tickCameraFollow(elapsedMs: number): void }
}

/** Before the first map: its systems hear the receiver that is there then. */
export function handOn(engine: Engine) {
  const excalibur = engine.excalibur as ExcaliburEngine
  const { screen } = excalibur
  const pointers = new PointerEventReceiver(excalibur.canvas, excalibur)
  const toWorld = (at: Vector) => {
    const { camera } = excalibur.currentScene
    const { width, height } = screen.resolution
    return vec(camera.pos.x + (at.x - width / 2) / camera.zoom, camera.pos.y + (at.y - height / 2) / camera.zoom)
  }
  Object.assign(excalibur.input, { pointers })
  Object.assign(screen, { pageToScreenCoordinates: (at: Vector) => at, screenToWorldCoordinates: toWorld })
  const frames = engine as unknown as CameraOfFrames
  excalibur.on('preupdate', () => frames.camera.beforeFrame(16))
  excalibur.on('postupdate', () => {
    frames.heroFollow.tick()
    frames.assistant.tickCameraFollow(16)
  })

  const said = { down: pointers.currentFrameDown, move: pointers.currentFrameMove, up: pointers.currentFrameUp }
  const tell = () => {
    pointers.update()
    pointers.clear()
  }
  const does = (kind: Kind, [x, y]: Point, type: PointerType) => {
    const id = type === PointerType.Touch ? 1 : 0
    const at = GlobalCoordinates.fromPagePosition(x, y, excalibur)
    if (kind !== 'move') pointers.currentFramePointerDown.set(id, kind === 'down')
    said[kind].push(new PointerEvent(kind, id, PointerButton.Left, type, at, {} as never))
    tell()
  }
  return {
    down: (at: Point, type = PointerType.Mouse) => does('down', at, type),
    move: (at: Point, type = PointerType.Mouse) => does('move', at, type),
    up: (at: Point, type = PointerType.Mouse) => does('up', at, type),
    tap(at: Point, type = PointerType.Mouse) {
      does('down', at, type)
      does('up', at, type)
    },
    /** One notch: nearer, or farther away below 0. */
    wheel([x, y]: Point, notches: number) {
      const at = toWorld(vec(x, y))
      const lines = -3 * notches
      pointers.currentFrameWheel.push(
        new WheelEvent(at.x, at.y, x, y, x, y, 0, 0, lines, 0, WheelDeltaMode.Line, {} as never),
      )
      tell()
    },
    /** Where a point of the map is on the canvas now. */
    seen({ x, y }: { x: number; y: number }): Point {
      const { camera } = excalibur.currentScene
      const { width, height } = screen.resolution
      return [(x - camera.pos.x) * camera.zoom + width / 2, (y - camera.pos.y) * camera.zoom + height / 2]
    },
  }
}
