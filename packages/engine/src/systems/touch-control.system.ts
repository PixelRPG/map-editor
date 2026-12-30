import {
  type Component,
  type ComponentCtor,
  type Entity,
  type EventEmitter,
  type PointerEvent,
  PointerType,
  type Query,
  type Scene,
  ScreenElement,
  type Subscription,
  System,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { HudStateComponent } from '../components/hud-state.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { type StickHold, TouchControlsComponent } from '../components/touch-controls.component.ts'
import { TouchInputComponent } from '../components/touch-input.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import {
  pauseButtonRect,
  restPauseButton,
  sceneTouchLayout,
  touchInUse,
  wakePauseButton,
} from '../services/scene-touch.ts'
import { HudGraphic, rasterTag } from '../services/hud-raster.ts'
import { KEYS_BY_PART } from '../services/key-words.ts'
import { keyboardInUse } from '../services/keyboard-seen.ts'
import { namedPart } from '../services/seats.ts'
import type { KeyboardPart } from '../utils/seats.ts'
import { pixelFontReady } from '../services/pixel-font.ts'
import { claimUi, deviceSurface, sceneSurface } from '../services/scene-ui.ts'
import { eventTime, type FrameStep, frameStep, stepAt } from '../services/frame-steps.ts'
import { isPlayerBusy } from '../services/player-busy.ts'
import type { TileSize } from '../services/foot-step.ts'
import { worldUnder } from '../services/play-camera.ts'
import { tileOf } from '../services/tapped-thing.ts'
import { figuresOnScreen } from '../services/talk-place.ts'
import { overlaps, toUiRect, type UiRect, uiSafeArea } from '../services/ui-anchor.ts'
import { isStickExplained } from '../services/walk-hint.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { uiScale } from '../utils/pixel-scale.ts'
import {
  onRect,
  type TouchButton,
  type TouchButtonSpec,
  touchControlAt,
  type TouchLayout,
  type TouchVerb,
} from '../services/touch-layout.ts'
import { rasterTouchButton, rasterTouchPiece, type TouchPicture } from '../services/touch-raster.ts'
import {
  clampStickOrigin,
  type StickPoint,
  STICK_BASE_PX,
  STICK_DEAD_ZONE_PX,
  STICK_HIDE_DELAY_MS,
  STICK_KNOB_PX,
  STICK_TAP_MS,
  stickKnobOffset,
  stickVector,
} from '../services/virtual-stick.ts'
import { effectiveLanguages, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { ACTION_PROMPT_SLOT } from './action-prompt.system.ts'

/** Under the text box and the captions, over the game and the border around its picture (990). */
const Z = 995
/** The stick's plate is large and only a hint: the map stays readable through it. */
const STICK_BASE_OPACITY = 0.5
/** A button over somebody lets them be seen, and is still there to find; that takes so long to come and go. */
const OVER_SOMEBODY_OPACITY = 0.45
const FADE_MS = 200
/** How often it is asked who stands under a button. */
const LOOK_MS = 100
/** Between a button and the name of its key, in CSS pixels. */
const KEY_TAG_GAP = 4

/** In the order one finger does them. */
const KINDS = ['down', 'move', 'up'] as const

interface LateTouch {
  readonly pointerId: number
  readonly kind: (typeof KINDS)[number]
  readonly atMs: number
  /** `null` until the frame has handed out all of them. */
  step: number | null
  readonly act: () => void
}

interface Drawn {
  readonly element: ScreenElement
  readonly picture: TouchPicture
}

/** What is on screen, and the layout and skin it was drawn for. */
interface ControlsResource {
  readonly layout: TouchLayout
  readonly skin: DrawnSkin
  readonly buttons: ReadonlyMap<TouchVerb, Drawn>
  readonly base: Drawn
  readonly knob: Drawn
  /** The names of the buttons' keys beside them, while somebody uses both; see {@link keyTags}. */
  readonly tags: readonly ScreenElement[]
  /** What the names were drawn for; `null` = there are none. */
  readonly namedIn: string | null
  readonly namedPart: KeyboardPart
  /** How long the stick has been without a thumb. */
  stickIdleMs: number
  /** Whether the HUD slots make room for the stick, so that the words about it do not cover it. */
  stickClaimed: boolean
  /** What lies on somebody, as it was seen so long ago. */
  over: ReadonlySet<ScreenElement>
  lookedMs: number
}

/** A small child leaves the finger down for longer than somebody who taps every day. */
const SLOW_TAP_MS = 500

const resources = new WeakMap<Scene, ControlsResource>()

/** The pause button by itself: it stays while the others are taken. */
interface PauseResource {
  readonly at: UiRect
  readonly skin: DrawnSkin
  readonly drawn: Drawn
}

const pauseButtons = new WeakMap<Scene, PauseResource>()
/** The place the pause button has claimed, as it was when it did. */
const claimed = new WeakMap<Scene, UiRect>()

/**
 * The on-screen joystick and buttons of a run: drawn in the game canvas from
 * the skin and read from the canvas's own pointers, so a browser export has
 * them too. Every finger is a pointer of its own, so one can steer while
 * another presses.
 *
 * It writes {@link TouchInputComponent}, which `InputSystem` merges with the
 * keyboard; it has to run before that one. Which buttons there are is up to
 * the game systems (`GameSystemSpec.touchButtons`).
 *
 * Where a control is, is one rule ({@link sceneTouchLayout}). `PointerGestureSystem`
 * asks the same rule, so a press on a control is never also a tap or a drag.
 * Only where the stick would come up under a finger that is gone again at once,
 * without a step, is it a tap on the ground after all: that is half a phone.
 *
 * While `ControlLockComponent` is there, when a pause begins and when the run
 * ends, every finger is let go of: it has to come down again to count. The
 * pause button stays under a lock, and goes while the run is paused. Without a
 * touch it is all there is, and comes and goes with the mouse.
 */
export class TouchControlSystem extends System {
  public readonly systemType = SystemType.Update
  public readonly kind = 'senses'

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null
  /** Whoever a button should not hide: who walks, who stands there to be talked to, and the hero. */
  private people: readonly Query<ComponentCtor<Component>>[] = []
  /** What fingers did in a step of the frame that is still to come. */
  private later: LateTouch[] = []
  private hasWritten = false

  constructor(
    private readonly declared: readonly TouchButtonSpec[] = [],
    private readonly languages?: ProjectLanguages,
    private locale?: string,
    private readonly events?: EventEmitter<EngineEventMap>,
    /** The size of a tile in world pixels. */
    private readonly tile?: () => TileSize,
  ) {
    super()
  }

  /** Switch the language of the keys' names; `undefined` = the project default. */
  public setLocale(locale: string | undefined): void {
    this.locale = locale
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    this.people = [MovementComponent, TriggerComponent, PlayerComponent].map((type) =>
      world.queryManager.createQuery<ComponentCtor<Component>>([type]),
    )
    const verbs = [...this.declared].sort((a, b) => a.order - b.order).map((button) => button.verb)
    SessionState.set(scene, new TouchControlsComponent(verbs))
    const pointers = scene.engine.input.pointers
    const release = () => this.letGo(scene)
    const subscriptions: Subscription[] = [
      pointers.on('down', (event) => this.inTime(event, 'down', () => this.press(scene, event))),
      pointers.on('move', (event) => this.inTime(event, 'move', () => this.move(scene, event))),
      pointers.on('up', (event) => this.inTime(event, 'up', () => this.lift(scene, event.pointerId, true))),
      pointers.on('cancel', (event) => this.inTime(event, 'up', () => this.lift(scene, event.pointerId, false))),
    ]
    this.subscriptions.add(
      ...subscriptions,
      SessionState.subscribe(scene, ControlLockComponent, (lock) => lock && release()),
      SessionState.subscribe(scene, PausedComponent, release),
      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        if (mode) return
        release()
        this.erase(scene)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
    if (!this.scene) return
    this.letGo(this.scene)
    this.erase(this.scene)
    this.scene = null
  }

  public onUpdate(elapsedMs: number): void {
    const scene = this.scene
    const controls = scene && SessionState.get(scene, TouchControlsComponent)
    if (!scene || !controls) return
    this.catchUp(scene)
    claimPauseButton(scene)
    restPauseButton(scene.engine, elapsedMs)
    const layout = sceneTouchLayout(scene)
    if (!layout) {
      this.hide(scene)
      const pause = pauseButtons.get(scene)
      if (pause) pause.drawn.element.graphics.isVisible = false
      return
    }
    if (controls.stick) controls.stick = heldFor(controls.stick, elapsedMs)
    this.publish(scene, controls)
    this.presentPause(scene, layout, controls)
    if (layout.stick) this.present(scene, this.drawnFor(scene, layout), controls, elapsedMs)
    else this.hide(scene)
    controls.tapped.length = 0
  }

  /**
   * Do it in the step of the frame it happened in. Excalibur hands out all of a
   * frame at its beginning, every "up" before every "move", so a short push of
   * the stick was none, or a tap on the ground below the thumb. That holds for a
   * frame of one step, too: so counts one after the page stood still for long.
   */
  private inTime(event: PointerEvent, kind: LateTouch['kind'], act: () => void): void {
    const atMs = eventTime(event.nativeEvent as Event)
    this.later.push({ pointerId: event.pointerId, kind, atMs, step: null, act })
  }

  /** What is due in this step. What the frame has no step left for, or never came to, comes in the next one. */
  private catchUp(scene: Scene): void {
    if (this.later.length === 0) return
    const step = frameStep(scene.engine)
    if (step.index === 0 || this.later.some((touch) => touch.step === null)) this.settle(step)
    const isDue = (touch: LateTouch) => touch.step !== null && touch.step <= step.index
    const due = this.later.filter(isDue)
    this.later = this.later.filter((touch) => !isDue(touch))
    for (const { act } of due) act()
  }

  /**
   * Put them in order, from this step on. A finger is down for a step at least,
   * and up for one before the next comes, or nobody sees it.
   */
  private settle(now: FrameStep): void {
    // Browsers round the time, and a finger moves before it leaves.
    this.later.sort((a, b) => a.atMs - b.atMs || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind))
    let last = now.index
    let free = now.index
    const downs = new Map<number, number>()
    for (const touch of this.later) {
      const { kind, pointerId, atMs } = touch
      const from = kind === 'down' ? free : kind === 'up' ? (downs.get(pointerId) ?? -1) + 1 : 0
      touch.step = Math.max(stepAt(now, atMs), last, from)
      last = touch.step
      if (kind === 'down') downs.set(pointerId, last)
      if (kind === 'up') free = last + 1
    }
  }

  private press(scene: Scene, event: PointerEvent): void {
    if (event.pointerType !== PointerType.Touch) wakePauseButton(scene.engine)
    const controls = SessionState.get(scene, TouchControlsComponent)
    const layout = sceneTouchLayout(scene)
    if (!controls || !layout) return
    const { pointerId, screenPos } = event
    const control = touchControlAt(layout, screenPos.x, screenPos.y)
    // A mouse has nothing else to pause with, and other ways to do the rest.
    if (event.pointerType !== PointerType.Touch && control !== 'pause') return
    if (control === 'stick') {
      if (controls.stick || !layout.stick) return
      const origin = clampStickOrigin(screenPos, layout.stick)
      const from = { x: screenPos.x, y: screenPos.y }
      controls.stick = { pointerId, origin, knob: stickKnobOffset(origin, from), from, heldMs: 0, steers: false }
    } else if (control) {
      if (control === 'action' && this.isNothingButInTheWay(scene, screenPos)) {
        this.events?.emit(EngineEvent.POINTER_TAP, { screenPos: { x: screenPos.x, y: screenPos.y } })
        return
      }
      controls.buttons.push({ pointerId, verb: control, on: true })
      controls.tapped.push(control)
    }
  }

  private move(scene: Scene, { pointerId, pointerType, screenPos }: PointerEvent): void {
    if (pointerType !== PointerType.Touch) wakePauseButton(scene.engine)
    const controls = SessionState.get(scene, TouchControlsComponent)
    if (!controls) return
    if (controls.stick?.pointerId === pointerId) {
      const { origin, from } = controls.stick
      const steers =
        controls.stick.steers || Math.hypot(screenPos.x - from.x, screenPos.y - from.y) >= STICK_DEAD_ZONE_PX
      controls.stick = { ...controls.stick, knob: stickKnobOffset(origin, screenPos), steers }
      return
    }
    const hold = controls.buttons.find((button) => button.pointerId === pointerId)
    if (!hold) return
    const layout = sceneTouchLayout(scene)
    const rect = hold.verb === 'pause' ? layout?.pause : layout?.buttons.find((button) => button.verb === hold.verb)
    hold.on = !!rect && onRect(rect, screenPos.x, screenPos.y)
  }

  private lift(scene: Scene, pointerId: number, isReleased: boolean): void {
    const controls = SessionState.get(scene, TouchControlsComponent)
    if (!controls) return
    const { stick } = controls
    if (stick?.pointerId === pointerId) {
      controls.stick = null
      if (isReleased && isTap(stick)) this.events?.emit(EngineEvent.POINTER_TAP, { screenPos: stick.from })
    }
    controls.buttons = controls.buttons.filter((button) => button.pointerId !== pointerId)
  }

  private letGo(scene: Scene): void {
    const controls = SessionState.get(scene, TouchControlsComponent)
    if (!controls) return
    this.later = []
    controls.stick = null
    controls.buttons = []
    controls.tapped = []
    this.publish(scene, controls)
  }

  private publish(scene: Scene, controls: TouchControlsComponent): void {
    const input = SessionState.get(scene, TouchInputComponent)
    if (!input) return
    const { moveX, moveY } = controls.stick?.steers ? stickVector(controls.stick.knob) : { moveX: 0, moveY: 0 }
    input.pauseHeld = isHeld(controls, 'pause')
    // A mouse has the pause button alone; the rest is not this system's to clear, but for what it wrote itself.
    const isInUse = touchInUse(scene.engine)
    if (!isInUse && !this.hasWritten) return
    this.hasWritten = isInUse
    input.moveX = moveX
    input.moveY = moveY
    input.actionHeld = isHeld(controls, 'action')
    input.attackHeld = isHeld(controls, 'attack')
  }

  /** The controls' pictures, drawn anew only when the layout or the skin is another one. */
  private drawnFor(scene: Scene, layout: TouchLayout): ControlsResource {
    const skin = sceneSkin(scene)
    const last = resources.get(scene)
    // The names wait for the letters they are drawn with.
    const namedIn = keyboardInUse(scene.engine) && pixelFontReady() ? this.speaks() : null
    const part = namedPart(scene.engine)
    if (last?.layout === layout && last.skin === skin && last.namedIn === namedIn && last.namedPart === part)
      return last
    this.eraseControls(scene)
    const piece = (name: string, piece: 'plate' | 'button', css: number): Drawn => {
      const drawn = draw(scene, name, rasterTouchPiece(scene, layout, piece, css))
      drawn.element.graphics.isVisible = false
      return drawn
    }
    const resource: ControlsResource = {
      layout,
      skin,
      buttons: new Map(
        layout.buttons.map(({ verb, x, y, width }) => [
          verb,
          draw(scene, `touch-${verb}`, rasterTouchButton(scene, layout, verb, width), vec(x, y)),
        ]),
      ),
      base: piece('touch-stick-base', 'plate', STICK_BASE_PX),
      knob: piece('touch-stick-knob', 'button', STICK_KNOB_PX),
      tags:
        namedIn === null
          ? []
          : keyTags(scene, layout, skin, (verb) => resolveText(KEYS_BY_PART[part][verb], namedIn, this.fallback())),
      namedIn,
      namedPart: part,
      stickIdleMs: STICK_HIDE_DELAY_MS,
      stickClaimed: false,
      over: new Set(),
      lookedMs: LOOK_MS,
    }
    resource.base.element.graphics.opacity = STICK_BASE_OPACITY
    resources.set(scene, resource)
    return resource
  }

  private fallback(): string {
    return effectiveLanguages(this.languages).default
  }

  private speaks(): string {
    return this.locale ?? this.fallback()
  }

  private presentPause(scene: Scene, layout: TouchLayout, controls: TouchControlsComponent): void {
    const skin = sceneSkin(scene)
    const { pause } = layout
    let button = pauseButtons.get(scene)
    if (!pause) {
      if (button) button.drawn.element.graphics.isVisible = false
      return
    }
    if (button?.at !== pause || button.skin !== skin) {
      button?.drawn.element.kill()
      const picture = rasterTouchButton(scene, layout, 'pause', pause.width)
      button = { at: pause, skin, drawn: draw(scene, 'touch-pause', picture, vec(pause.x, pause.y)) }
      pauseButtons.set(scene, button)
    }
    button.drawn.element.graphics.isVisible = true
    button.drawn.picture.frame.highlight = isHeld(controls, 'pause') ? 0 : -1
  }

  private present(scene: Scene, drawn: ControlsResource, controls: TouchControlsComponent, elapsedMs: number): void {
    for (const [verb, { element, picture }] of drawn.buttons) {
      element.graphics.isVisible = true
      picture.frame.highlight = isHeld(controls, verb) ? 0 : -1
    }
    for (const tag of drawn.tags) tag.graphics.isVisible = true
    const still = [...[...drawn.buttons.values()].map(({ element }) => element), ...drawn.tags]
    drawn.lookedMs += elapsedMs
    if (drawn.lookedMs >= LOOK_MS) {
      drawn.lookedMs = 0
      drawn.over = this.overSomebody(scene, still)
    }
    for (const element of still) fade(element, drawn.over.has(element) ? OVER_SOMEBODY_OPACITY : 1, elapsedMs)
    const { stick } = controls
    // It stays a moment: a player correcting their grip lifts and lands
    // again within a few frames, and a stick that blinks reads as a glitch.
    drawn.stickIdleMs = stick ? 0 : drawn.stickIdleMs + elapsedMs
    const area = drawn.layout.stick
    const explained = area !== null && isStickExplained(scene)
    const shown = explained || drawn.stickIdleMs < STICK_HIDE_DELAY_MS
    drawn.base.element.graphics.isVisible = shown
    drawn.knob.element.graphics.isVisible = shown
    if (area && explained !== drawn.stickClaimed) {
      claimStick(scene, explained ? waitingStick(area) : null)
      drawn.stickClaimed = explained
    }
    if (area && explained && !stick) {
      const { x, y } = waitingStick(area)
      for (const piece of [drawn.base, drawn.knob]) centre(piece, x, y, drawn.layout)
    }
    if (!stick) return
    centre(drawn.base, stick.origin.x, stick.origin.y, drawn.layout)
    centre(drawn.knob, stick.origin.x + stick.knob.x, stick.origin.y + stick.knob.y, drawn.layout)
  }

  /** The button would do nothing now and lies on somebody just there, so the finger means them. */
  private isNothingButInTheWay(scene: Scene, { x, y }: StickPoint): boolean {
    if (SessionState.get(scene, HudStateComponent)?.values.has(ACTION_PROMPT_SLOT) || isPlayerBusy(scene)) return false
    const others = this.people.flatMap(({ entities }) => entities).filter((entity) => !entity.has(PlayerComponent))
    return (
      figuresOnScreen(scene, new Set(others), 1).some((figure) => onRect(figure, x, y)) ||
      this.isOnThing(scene, others, { x, y })
    )
  }

  /** Whether one of `things` has the tile under a point: a way out one walks onto often has no picture of its own. */
  private isOnThing(scene: Scene, things: readonly Entity[], point: StickPoint): boolean {
    const size = this.tile?.()
    const at = size && worldUnder(scene, vec(point.x, point.y))
    if (!size || !at) return false
    const [tileX, tileY] = [Math.floor(at.x / size.width), Math.floor(at.y / size.height)]
    return things.some((thing) => {
      const on = thing.isActive ? tileOf(thing, size) : null
      return on?.tileX === tileX && on.tileY === tileY
    })
  }

  /** Which of `elements` lie on somebody now. */
  private overSomebody(scene: Scene, elements: readonly ScreenElement[]): Set<ScreenElement> {
    const people = figuresOnScreen(scene, new Set(this.people.flatMap(({ entities }) => entities)), 1)
    return new Set(
      elements.filter(({ pos, graphics }) => {
        const { width, height } = graphics.localBounds
        return people.some((figure) => overlaps(figure, { x: pos.x, y: pos.y, width, height }))
      }),
    )
  }

  /** Off the screen for as long as the controls are taken; what was drawn is kept. */
  private hide(scene: Scene): void {
    const drawn = resources.get(scene)
    if (!drawn) return
    drawn.stickIdleMs = STICK_HIDE_DELAY_MS
    for (const element of elementsOf(drawn)) element.graphics.isVisible = false
  }

  private erase(scene: Scene): void {
    this.eraseControls(scene)
    pauseButtons.get(scene)?.drawn.element.kill()
    pauseButtons.delete(scene)
    claimed.delete(scene)
    claimUi(scene, 'pause', null)
  }

  private eraseControls(scene: Scene): void {
    const drawn = resources.get(scene)
    if (!drawn) return
    for (const element of elementsOf(drawn)) element.kill()
    for (const { verb } of drawn.layout.buttons) claimUi(scene, `key-${verb}`, null)
    claimStick(scene, null)
    resources.delete(scene)
  }
}

function heldFor(stick: StickHold, elapsedMs: number): StickHold {
  const heldMs = stick.heldMs + elapsedMs
  return { ...stick, heldMs, steers: stick.steers || heldMs >= STICK_TAP_MS }
}

/** Whether nobody has walked with it and it was not held for long: that finger meant what is under it. */
function isTap({ steers, knob, heldMs }: StickHold): boolean {
  if (!steers) return true
  const { moveX, moveY } = stickVector(knob)
  return heldMs < SLOW_TAP_MS && moveX === 0 && moveY === 0
}

function draw(scene: Scene, name: string, picture: TouchPicture, at = vec(0, 0)): Drawn {
  const element = new ScreenElement({ name, pos: at, z: Z, anchor: vec(0, 0) })
  element.graphics.use(picture.graphic)
  scene.add(element)
  return { element, picture }
}

function fade({ graphics }: ScreenElement, to: number, elapsedMs: number): void {
  const step = ((1 - OVER_SOMEBODY_OPACITY) * elapsedMs) / FADE_MS
  const { opacity } = graphics
  if (opacity !== to) graphics.opacity = opacity < to ? Math.min(to, opacity + step) : Math.max(to, opacity - step)
}

function elementsOf({ buttons, base, knob, tags }: ControlsResource): ScreenElement[] {
  return [...[...buttons.values(), base, knob].map(({ element }) => element), ...tags]
}

/**
 * The name of its key beside every button, on the side of the hand that is
 * free. Fingers and keys together is a tablet with a keyboard or a laptop with
 * a touch screen; nobody else sees these.
 */
function keyTags(
  scene: Scene,
  layout: TouchLayout,
  skin: DrawnSkin,
  nameOf: (verb: TouchVerb) => string,
): ScreenElement[] {
  const surface = sceneSurface(scene)
  const device = deviceSurface(scene)
  if (!surface || !device) return []
  const { viewport, inset, ratio } = surface
  const pictureK = uiScale(viewport)
  const area = uiSafeArea(viewport, pictureK, inset)
  // As big as the buttons they stand beside, which belong to the device, not to a fixed picture.
  const k = uiScale(device.viewport)
  return layout.buttons.flatMap(({ verb, x, y, width, height }) => {
    const picture = rasterTag(skin, nameOf(verb), k)
    if (!picture) return []
    const size = { width: (picture.width * k) / ratio, height: (picture.height * k) / ratio }
    const onTheLeft = x + width / 2 > device.viewport.width / ratio / 2
    const at = {
      x: Math.round((onTheLeft ? x - KEY_TAG_GAP - size.width : x + width + KEY_TAG_GAP) * ratio) / ratio,
      y: Math.round((y + (height - size.height) / 2) * ratio) / ratio,
    }
    const element = new ScreenElement({ name: `touch-key-${verb}`, pos: vec(at.x, at.y), z: Z, anchor: vec(0, 0) })
    element.graphics.use(new HudGraphic(picture.canvas, ratio))
    scene.add(element)
    claimUi(scene, `key-${verb}`, toUiRect({ ...at, ...size }, area, pictureK, ratio))
    return [element]
  })
}

/** The HUD slots make room for the button, also while the pause window hides it. */
function claimPauseButton(scene: Scene): void {
  const rect = pauseButtonRect(scene)
  if (rect === (claimed.get(scene) ?? null)) return
  if (!rect) {
    claimUi(scene, 'pause', null)
    claimed.delete(scene)
    return
  }
  const surface = sceneSurface(scene)
  if (!surface) return
  const { viewport, inset, ratio } = surface
  const k = uiScale(viewport)
  claimUi(scene, 'pause', toUiRect(rect, uiSafeArea(viewport, k, inset), k, ratio))
  claimed.set(scene, rect)
}

/** Low in its corner, where a thumb is anyway, and off the middle of the map. */
function waitingStick(area: UiRect): StickPoint {
  return clampStickOrigin({ x: area.x + area.width / 2, y: area.y + area.height }, area)
}

function claimStick(scene: Scene, middle: StickPoint | null): void {
  const surface = middle && sceneSurface(scene)
  if (!surface) {
    claimUi(scene, 'stick', null)
    return
  }
  const { viewport, inset, ratio } = surface
  const k = uiScale(viewport)
  const rect = {
    x: middle.x - STICK_BASE_PX / 2,
    y: middle.y - STICK_BASE_PX / 2,
    width: STICK_BASE_PX,
    height: STICK_BASE_PX,
  }
  claimUi(scene, 'stick', toUiRect(rect, uiSafeArea(viewport, k, inset), k, ratio))
}

function isHeld(controls: TouchControlsComponent, verb: TouchButton): boolean {
  return controls.tapped.includes(verb) || controls.buttons.some((button) => button.verb === verb && button.on)
}

/** Put the middle of `drawn` at a point, on whole device pixels. */
function centre({ element, picture }: Drawn, x: number, y: number, { ratio }: TouchLayout): void {
  const at = (centre: number, size: number) => Math.round(centre * ratio - size / 2) / ratio
  element.pos.setTo(at(x, picture.frame.width), at(y, picture.frame.height))
}
