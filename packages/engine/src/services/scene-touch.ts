import { type Engine as ExcaliburEngine, PointerType, type Scene } from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import { SessionState } from '../utils/session-state.ts'
import { isPlayedHere } from './runtime-mode.ts'
import { getCoveredAreas } from './covered-areas.ts'
import { areHandsTaken } from './menu-state.ts'
import { hasLargeLetters } from './large-letters.ts'
import { deviceSurface, scenePicture, scenePixelRatio } from './scene-ui.ts'
import {
  type TouchButton,
  type TouchButtonSpec,
  type TouchHand,
  type TouchLayout,
  type TouchVerb,
  touchControlAt,
  touchLayout,
} from './touch-layout.ts'
import type { UiRect } from './ui-anchor.ts'
import { getHostInset, type UiInset } from './ui-inset.ts'
import { onlyWatches } from './whose-eyes.ts'

/**
 * What is known of fingers on an engine; nothing = there is no touch screen that anybody knows of.
 * `offered`: there is one, and nobody has used it yet. `resting`: somebody plays with something else just now.
 */
const fingers = new WeakMap<ExcaliburEngine, 'offered' | 'used' | 'resting'>()

/** A finger was used: a run shows its controls until a mouse takes over. */
export function noteTouch(engine: ExcaliburEngine): void {
  fingers.set(engine, 'used')
}

/** The device has a touch screen: a run shows its controls until it is played with something else. */
export function noteTouchscreen(engine: ExcaliburEngine): void {
  if (!fingers.has(engine)) fingers.set(engine, 'offered')
}

/** A mouse is in the hand. It does with a click what the buttons do, and they would only lie on the map. */
export function noteMouse(engine: ExcaliburEngine): void {
  if (fingers.has(engine)) fingers.set(engine, 'resting')
}

/** A key was pressed. Fingers and keys go together, but a finger has to have been there. */
export function noteKeys(engine: ExcaliburEngine): void {
  if (fingers.get(engine) === 'offered') fingers.set(engine, 'resting')
}

/** Whether fingers play just now, so that a run has its controls on the screen. */
export function touchInUse(engine: ExcaliburEngine): boolean {
  const known = fingers.get(engine)
  return known === 'offered' || known === 'used'
}

/** Whether there is a touch screen, whatever is in the hand just now. */
export function hasTouch(engine: ExcaliburEngine): boolean {
  return fingers.has(engine)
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

/** So far a mouse has to go to be in a hand, in CSS pixels. A browser reports moves of one that lies still. */
const MOUSE_MOVED_PX = 4

/** Notice fingers and mouse on `engine`'s canvas, whatever they are there for. */
export function watchTouch(engine: ExcaliburEngine): void {
  const down = new Set<number>()
  let mouseAt: { x: number; y: number } | null = null
  const { pointers } = engine.input
  pointers.on('down', ({ pointerId, pointerType }) => {
    if (pointerType === PointerType.Mouse) {
      if (down.size === 0) noteMouse(engine)
    } else if (pointerType === PointerType.Touch) {
      down.add(pointerId)
      mouseAt = null
      noteTouch(engine)
    }
  })
  pointers.on('move', ({ pointerType, screenPos: { x, y } }) => {
    // Under a finger that steers, nothing goes away.
    if (pointerType !== PointerType.Mouse || down.size > 0) return
    mouseAt ??= { x, y }
    if (Math.hypot(x - mouseAt.x, y - mouseAt.y) < MOUSE_MOVED_PX) return
    mouseAt = { x, y }
    noteMouse(engine)
  })
  for (const end of ['up', 'cancel'] as const) pointers.on(end, ({ pointerId }) => void down.delete(pointerId))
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
  readonly large: boolean
  readonly verbs: readonly TouchVerb[]
  readonly free: TouchLayout
  /** The same pause button, as an object too. */
  readonly locked: TouchLayout
  readonly buttonsOverMap: readonly UiRect[]
}

const NOTHING: readonly UiRect[] = []

const layouts = new WeakMap<Scene, LaidOut>()

/**
 * The controls as they are now, the same object until something moves them;
 * `null` while no run is on, it is paused or a menu is open over it. For somebody without a finger on
 * the screen it is the pause button alone, and `null` while the mouse rests;
 * not during a text or a scene, where whoever reads moves nothing and needs a
 * way out most. Whoever only watches somebody else play has that button alone, too: it opens their menu.
 */
export function sceneTouchLayout(scene: Scene): TouchLayout | null {
  const laidOut = areHandsTaken(scene) ? null : layOut(scene)
  if (!laidOut) return null
  const isInUse = laidOut.touched || (awake.get(scene.engine) ?? 0) > 0
  if (onlyWatches(scene)) return isInUse ? laidOut.locked : null
  if (SessionState.get(scene, ControlLockComponent)) return laidOut.locked
  return isInUse ? laidOut.free : null
}

/**
 * Where the pause button of a run is, in CSS pixels, the same object until it
 * moves. Also while the pause window or a resting mouse has taken it off the
 * screen, so nothing that keeps off it moves with that.
 */
export function pauseButtonRect(scene: Scene): UiRect | null {
  return layOut(scene)?.free.pause ?? null
}

/**
 * What lies over the map of a run and takes the press meant for it, in CSS pixels: the
 * buttons, and what the host draws there. The same list until something moves, also
 * during a text or while the pause button has gone for a resting mouse.
 */
export function buttonsOverMap(scene: Scene): readonly UiRect[] {
  return layOut(scene)?.buttonsOverMap ?? NOTHING
}

function layOut(scene: Scene): LaidOut | null {
  const engine = scene.engine
  const controls = SessionState.get(scene, TouchControlsComponent)
  if (!controls || !isPlayedHere(scene)) return null
  const { width, height } = engine.screen.resolution
  const ratio = scenePixelRatio(scene)
  const inset = getHostInset(engine)
  const covered = getCoveredAreas(engine)
  const picture = scenePicture(scene)
  const handed = hands.get(engine)
  const isTouched = touchInUse(engine)
  const large = hasLargeLetters(engine)
  let last = layouts.get(scene)
  const same =
    last?.width === width &&
    last.height === height &&
    last.ratio === ratio &&
    last.inset === inset &&
    last.covered === covered &&
    last.picture === picture &&
    last.handed === handed &&
    last.touched === isTouched &&
    last.large === large &&
    last.verbs === controls.verbs
  if (!last || !same) {
    // The thumbs hold the device, not the game's picture.
    const surface = deviceSurface(scene)
    if (!surface) return null
    const request = { ...surface, covered, picture, handed, verbs: controls.verbs, mouse: !isTouched }
    const free = touchLayout(request)
    const locked = { ...touchLayout({ ...request, locked: true }), pause: free.pause }
    const buttonsOverMap = [...free.buttons, free.pause, ...covered]
    last = {
      width,
      height,
      ratio,
      inset,
      covered,
      picture,
      handed,
      touched: isTouched,
      large,
      verbs: controls.verbs,
      free,
      locked,
      buttonsOverMap,
    }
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

/** The buttons there can be on this scene. A finger on one that is gone holds nothing any more. */
export function declareTouchVerbs(scene: Scene, buttons: readonly TouchButtonSpec[] = []): void {
  const verbs = [...buttons].sort((a, b) => a.order - b.order).map(({ verb }) => verb)
  const before = SessionState.get(scene, TouchControlsComponent)
  const now = new TouchControlsComponent(verbs)
  if (before) {
    const isThere = (button: TouchButton) => button === 'pause' || verbs.includes(button)
    now.stick = before.stick
    now.buttons = before.buttons.filter(({ verb }) => isThere(verb))
    now.tapped = before.tapped.filter(isThere)
  }
  SessionState.set(scene, now)
}

/** Show the button of a verb, or take it away while the verb does nothing. The others keep their order. */
export function offerTouchVerb(scene: Scene, verb: TouchVerb, isOffered: boolean): void {
  const controls = SessionState.get(scene, TouchControlsComponent)
  if (!controls?.declared.includes(verb) || controls.verbs.includes(verb) === isOffered) return
  controls.verbs = controls.declared.filter((one) => (one === verb ? isOffered : controls.verbs.includes(one)))
}

/** Whether a finger is down on a control, or was and has slid off it. */
export function holdsTouchControl(scene: Scene): boolean {
  const controls = SessionState.get(scene, TouchControlsComponent)
  return !!controls && (controls.stick !== null || controls.buttons.length > 0)
}
