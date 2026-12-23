import { type Engine as ExcaliburEngine, PointerType, type Scene } from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { isRuntimeModeActive } from './runtime-mode.ts'
import { getCoveredAreas } from './covered-areas.ts'
import { isRunPaused } from './run-pause.ts'
import { deviceSurface, scenePicture, scenePixelRatio } from './scene-ui.ts'
import { type TouchHand, type TouchLayout, touchControlAt, touchLayout } from './touch-layout.ts'
import type { UiRect } from './ui-anchor.ts'
import { getHostInset, type UiInset } from './ui-inset.ts'

/** Engines a finger has touched. Never taken back: controls that vanish in a run are worse than idle ones. */
const touched = new WeakSet<ExcaliburEngine>()

/** A finger was used: from now on a run shows its controls. */
export function noteTouch(engine: ExcaliburEngine): void {
  touched.add(engine)
}

/** Whether anybody has touched the screen, so that a run has its controls on it. */
export function touchInUse(engine: ExcaliburEngine): boolean {
  return touched.has(engine)
}

const hands = new WeakMap<ExcaliburEngine, TouchHand>()

/** The hand on the buttons, from the player's options. Kept here because every frame asks. */
export function setTouchHand(engine: ExcaliburEngine, hand: TouchHand): void {
  hands.set(engine, hand)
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
  readonly covered: readonly UiRect[]
  readonly picture: UiRect | null
  readonly handed: TouchHand | undefined
  readonly free: TouchLayout
  /** The same pause button, as an object too. */
  readonly locked: TouchLayout
}

const layouts = new WeakMap<Scene, LaidOut>()

/**
 * The controls as they are now, the same object until something moves them;
 * `null` while nobody has touched the screen, no run is on or it is paused.
 */
export function sceneTouchLayout(scene: Scene): TouchLayout | null {
  const laidOut = isRunPaused(scene) ? null : layOut(scene)
  if (!laidOut) return null
  return SessionState.get(scene, ControlLockComponent) ? laidOut.locked : laidOut.free
}

/**
 * Where the pause button of a run is, in CSS pixels, the same object until it
 * moves. Also while the pause window has taken it off the screen, so nothing
 * that keeps off it moves with that.
 */
export function pauseButtonRect(scene: Scene): UiRect | null {
  return layOut(scene)?.free.pause ?? null
}

function layOut(scene: Scene): LaidOut | null {
  const engine = scene.engine
  const controls = SessionState.get(scene, TouchControlsComponent)
  if (!controls || !touched.has(engine) || !isRuntimeModeActive(scene)) return null
  const { width, height } = engine.screen.resolution
  const ratio = scenePixelRatio(scene)
  const inset = getHostInset(engine)
  const covered = getCoveredAreas(engine)
  const picture = scenePicture(scene)
  const handed = hands.get(engine)
  let last = layouts.get(scene)
  const same =
    last?.width === width &&
    last.height === height &&
    last.ratio === ratio &&
    last.inset === inset &&
    last.covered === covered &&
    last.picture === picture &&
    last.handed === handed
  if (!last || !same) {
    // The thumbs hold the device, not the game's picture.
    const surface = deviceSurface(scene)
    if (!surface) return null
    const request = { ...surface, covered, picture, handed, verbs: controls.verbs }
    const free = touchLayout(request)
    const locked = { ...touchLayout({ ...request, locked: true }), pause: free.pause }
    last = { width, height, ratio, inset, covered, picture, handed, free, locked }
    layouts.set(scene, last)
  }
  return last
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
