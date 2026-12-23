import { type Engine as ExcaliburEngine, PointerType, type Scene } from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'
import { deviceSurface, scenePixelRatio } from './scene-ui.ts'
import { type TouchLayout, touchControlAt, touchLayout } from './touch-layout.ts'
import { getHostInset, type UiInset } from './ui-inset.ts'

/** Engines a finger has touched. Never taken back: controls that vanish in a run are worse than idle ones. */
const touched = new WeakSet<ExcaliburEngine>()

/** CSS pixels the host needs at the bottom of the controls' corners, and only there. */
const raised = new WeakMap<ExcaliburEngine, number>()

/** Keep the controls `bottom` CSS pixels up: the host has a button of its own in their corner. */
export function raiseTouchControls(engine: ExcaliburEngine, bottom: number): void {
  raised.set(engine, Number.isFinite(bottom) ? Math.max(0, bottom) : 0)
}

/** A finger was used: from now on a run shows its controls. */
export function noteTouch(engine: ExcaliburEngine): void {
  touched.add(engine)
}

/** Notice the first finger on `engine`'s canvas, whatever it is there for. */
export function watchTouch(engine: ExcaliburEngine): void {
  engine.input.pointers.on('down', (event) => {
    if (event.pointerType === PointerType.Touch) noteTouch(engine)
  })
}

interface LaidOut {
  readonly width: number
  readonly height: number
  readonly ratio: number
  readonly inset: UiInset
  readonly raise: number
  readonly free: TouchLayout
  readonly locked: TouchLayout
}

const layouts = new WeakMap<Scene, LaidOut>()

/**
 * The controls as they are now, the same object until something moves them;
 * `null` while nobody has touched the screen or no run is on.
 */
export function sceneTouchLayout(scene: Scene): TouchLayout | null {
  const engine = scene.engine
  const controls = SessionState.get(scene, TouchControlsComponent)
  if (!controls || !touched.has(engine) || !isRuntimeModeActive(scene)) return null
  const { width, height } = engine.screen.resolution
  const ratio = scenePixelRatio(scene)
  const inset = getHostInset(engine)
  const raise = raised.get(engine) ?? 0
  let last = layouts.get(scene)
  const same =
    last?.width === width &&
    last.height === height &&
    last.ratio === ratio &&
    last.inset === inset &&
    last.raise === raise
  if (!last || !same) {
    // The thumbs hold the device, not the game's picture.
    const surface = deviceSurface(scene)
    if (!surface) return null
    const bottom = Math.max(surface.inset.bottom, raise * ratio)
    const request = { ...surface, inset: { ...surface.inset, bottom }, verbs: controls.verbs }
    last = {
      width,
      height,
      ratio,
      inset,
      raise,
      free: touchLayout(request),
      locked: touchLayout({ ...request, locked: true }),
    }
    layouts.set(scene, last)
  }
  return SessionState.get(scene, ControlLockComponent) ? last.locked : last.free
}

/** Whether a press at (x, y), in CSS pixels of the canvas, belongs to the controls. */
export function isOnTouchControl(scene: Scene, x: number, y: number): boolean {
  const layout = sceneTouchLayout(scene)
  return layout !== null && touchControlAt(layout, x, y) !== null
}

/** Whether a finger is down on a control, or was and has slid off it. */
export function holdsTouchControl(scene: Scene): boolean {
  const controls = SessionState.get(scene, TouchControlsComponent)
  return !!controls && (controls.stick !== null || controls.buttons.length > 0)
}
