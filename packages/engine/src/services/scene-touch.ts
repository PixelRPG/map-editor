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

/** How long the pause button stays for a mouse that rests. */
export const PAUSE_BUTTON_REST_MS = 3000

const awake = new WeakMap<ExcaliburEngine, number>()

/**
 * Show the pause button to somebody who has not touched the screen: as a run
 * begins, so it can be found, and whenever the mouse moves. Per engine, because a
 * door is no new run.
 */
export function wakePauseButton(engine: ExcaliburEngine): void {
  awake.set(engine, PAUSE_BUTTON_REST_MS)
}

/** Let time pass for {@link wakePauseButton}. */
export function restPauseButton(engine: ExcaliburEngine, elapsedMs: number): void {
  const left = awake.get(engine) ?? 0
  if (left > 0) awake.set(engine, left - elapsedMs)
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
  readonly touched: boolean
  readonly free: TouchLayout
  /** The same pause button, as an object too. */
  readonly locked: TouchLayout
}

const layouts = new WeakMap<Scene, LaidOut>()

/**
 * The controls as they are now, the same object until something moves them;
 * `null` while no run is on or it is paused. For somebody who has not touched
 * the screen it is the pause button alone, and `null` while the mouse rests;
 * not during a text or a scene, where whoever reads moves nothing and needs a
 * way out most.
 */
export function sceneTouchLayout(scene: Scene): TouchLayout | null {
  const laidOut = isRunPaused(scene) ? null : layOut(scene)
  if (!laidOut) return null
  if (SessionState.get(scene, ControlLockComponent)) return laidOut.locked
  return laidOut.touched || (awake.get(scene.engine) ?? 0) > 0 ? laidOut.free : null
}

/**
 * Where the pause button of a run is, in CSS pixels, the same object until it
 * moves. Also while the pause window or a resting mouse has taken it off the
 * screen, so nothing that keeps off it moves with that.
 */
export function pauseButtonRect(scene: Scene): UiRect | null {
  return layOut(scene)?.free.pause ?? null
}

function layOut(scene: Scene): LaidOut | null {
  const engine = scene.engine
  const controls = SessionState.get(scene, TouchControlsComponent)
  if (!controls || !isRuntimeModeActive(scene)) return null
  const { width, height } = engine.screen.resolution
  const ratio = scenePixelRatio(scene)
  const inset = getHostInset(engine)
  const covered = getCoveredAreas(engine)
  const picture = scenePicture(scene)
  const handed = hands.get(engine)
  const isTouched = touched.has(engine)
  let last = layouts.get(scene)
  const same =
    last?.width === width &&
    last.height === height &&
    last.ratio === ratio &&
    last.inset === inset &&
    last.covered === covered &&
    last.picture === picture &&
    last.handed === handed &&
    last.touched === isTouched
  if (!last || !same) {
    // The thumbs hold the device, not the game's picture.
    const surface = deviceSurface(scene)
    if (!surface) return null
    const request = { ...surface, covered, picture, handed, verbs: controls.verbs, mouse: !isTouched }
    const free = touchLayout(request)
    const locked = { ...touchLayout({ ...request, locked: true }), pause: free.pause }
    last = { width, height, ratio, inset, covered, picture, handed, touched: isTouched, free, locked }
    layouts.set(scene, last)
  }
  return last
}

/**
 * Whether a press at (x, y), in CSS pixels of the canvas, belongs to the
 * controls. The stick is for fingers alone: where it would come up, a mouse
 * finds the ground.
 */
export function isOnTouchControl(scene: Scene, x: number, y: number, pointer = PointerType.Touch): boolean {
  const layout = sceneTouchLayout(scene)
  const control = layout && touchControlAt(layout, x, y)
  return control !== null && (control !== 'stick' || pointer === PointerType.Touch)
}

/** Whether a finger is down on a control, or was and has slid off it. */
export function holdsTouchControl(scene: Scene): boolean {
  const controls = SessionState.get(scene, TouchControlsComponent)
  return !!controls && (controls.stick !== null || controls.buttons.length > 0)
}
