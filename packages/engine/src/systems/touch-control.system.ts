import {
  type PointerEvent,
  PointerType,
  type Scene,
  ScreenElement,
  type Subscription,
  System,
  SystemType,
  vec,
  type World,
} from 'excalibur'
import { ControlLockComponent } from '../components/control-lock.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import { TouchInputComponent } from '../components/touch-input.component.ts'
import { type DrawnSkin, sceneSkin } from '../services/scene-skin.ts'
import {
  pauseButtonRect,
  restPauseButton,
  sceneTouchLayout,
  touchInUse,
  wakePauseButton,
} from '../services/scene-touch.ts'
import { claimUi, sceneSurface } from '../services/scene-ui.ts'
import { toUiRect, type UiRect, uiSafeArea } from '../services/ui-anchor.ts'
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
  STICK_BASE_PX,
  STICK_HIDE_DELAY_MS,
  STICK_KNOB_PX,
  stickKnobOffset,
  stickVector,
} from '../services/virtual-stick.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/** Under the text box and the captions, over the game and the border around its picture (990). */
const Z = 995
/** The stick's plate is large and only a hint: the map stays readable through it. */
const STICK_BASE_OPACITY = 0.5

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
  /** How long the stick has been without a thumb. */
  stickIdleMs: number
}

const resources = new WeakMap<Scene, ControlsResource>()

/** The pause button by itself: it stays while the others are taken. */
interface PauseResource {
  readonly at: TouchLayout['pause']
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
 *
 * While `ControlLockComponent` is there, when a pause begins and when the run
 * ends, every finger is let go of: it has to come down again to count. The
 * pause button stays under a lock, and goes while the run is paused. Without a
 * touch it is all there is, and comes and goes with the mouse.
 */
export class TouchControlSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()
  private scene: Scene | null = null

  constructor(private readonly declared: readonly TouchButtonSpec[] = []) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
    const verbs = [...this.declared].sort((a, b) => a.order - b.order).map((button) => button.verb)
    SessionState.set(scene, new TouchControlsComponent(verbs))
    const pointers = scene.engine.input.pointers
    const release = () => this.letGo(scene)
    const subscriptions: Subscription[] = [
      pointers.on('down', (event) => this.press(scene, event)),
      pointers.on('move', (event) => this.move(scene, event)),
      pointers.on('up', (event) => this.lift(scene, event.pointerId)),
      pointers.on('cancel', (event) => this.lift(scene, event.pointerId)),
    ]
    this.subscriptions.add(
      ...subscriptions,
      SessionState.subscribe(scene, ControlLockComponent, (lock) => lock && release()),
      SessionState.subscribe(scene, PausedComponent, (paused) => paused && release()),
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
    claimPauseButton(scene)
    restPauseButton(scene.engine, elapsedMs)
    const layout = sceneTouchLayout(scene)
    if (!layout) {
      this.hide(scene)
      const pause = pauseButtons.get(scene)
      if (pause) pause.drawn.element.graphics.isVisible = false
      return
    }
    this.publish(scene, controls)
    this.presentPause(scene, layout, controls)
    if (layout.stick) this.present(this.drawnFor(scene, layout), controls, elapsedMs)
    else this.hide(scene)
    controls.tapped.length = 0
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
      controls.stick = { pointerId, origin, knob: stickKnobOffset(origin, screenPos) }
    } else if (control) {
      controls.buttons.push({ pointerId, verb: control, on: true })
      controls.tapped.push(control)
    }
  }

  private move(scene: Scene, { pointerId, pointerType, screenPos }: PointerEvent): void {
    if (pointerType !== PointerType.Touch) wakePauseButton(scene.engine)
    const controls = SessionState.get(scene, TouchControlsComponent)
    if (!controls) return
    if (controls.stick?.pointerId === pointerId) {
      const { origin } = controls.stick
      controls.stick = { pointerId, origin, knob: stickKnobOffset(origin, screenPos) }
      return
    }
    const hold = controls.buttons.find((button) => button.pointerId === pointerId)
    if (!hold) return
    const layout = sceneTouchLayout(scene)
    const rect = hold.verb === 'pause' ? layout?.pause : layout?.buttons.find((button) => button.verb === hold.verb)
    hold.on = !!rect && onRect(rect, screenPos.x, screenPos.y)
  }

  private lift(scene: Scene, pointerId: number): void {
    const controls = SessionState.get(scene, TouchControlsComponent)
    if (!controls) return
    if (controls.stick?.pointerId === pointerId) controls.stick = null
    controls.buttons = controls.buttons.filter((button) => button.pointerId !== pointerId)
  }

  private letGo(scene: Scene): void {
    const controls = SessionState.get(scene, TouchControlsComponent)
    if (!controls) return
    controls.stick = null
    controls.buttons = []
    controls.tapped = []
    this.publish(scene, controls)
  }

  private publish(scene: Scene, controls: TouchControlsComponent): void {
    const input = SessionState.get(scene, TouchInputComponent)
    if (!input) return
    const { moveX, moveY } = controls.stick ? stickVector(controls.stick.knob) : { moveX: 0, moveY: 0 }
    input.pauseHeld = isHeld(controls, 'pause')
    // A mouse has the pause button alone; the rest is not this system's to clear.
    if (!touchInUse(scene.engine)) return
    input.moveX = moveX
    input.moveY = moveY
    input.actionHeld = isHeld(controls, 'action')
    input.attackHeld = isHeld(controls, 'attack')
  }

  /** The controls' pictures, drawn anew only when the layout or the skin is another one. */
  private drawnFor(scene: Scene, layout: TouchLayout): ControlsResource {
    const skin = sceneSkin(scene)
    const last = resources.get(scene)
    if (last?.layout === layout && last.skin === skin) return last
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
      stickIdleMs: STICK_HIDE_DELAY_MS,
    }
    resource.base.element.graphics.opacity = STICK_BASE_OPACITY
    resources.set(scene, resource)
    return resource
  }

  private presentPause(scene: Scene, layout: TouchLayout, controls: TouchControlsComponent): void {
    const skin = sceneSkin(scene)
    const { pause } = layout
    let button = pauseButtons.get(scene)
    if (button?.at !== pause || button.skin !== skin) {
      button?.drawn.element.kill()
      const picture = rasterTouchButton(scene, layout, 'pause', pause.width)
      button = { at: pause, skin, drawn: draw(scene, 'touch-pause', picture, vec(pause.x, pause.y)) }
      pauseButtons.set(scene, button)
    }
    button.drawn.element.graphics.isVisible = true
    button.drawn.picture.frame.highlight = isHeld(controls, 'pause') ? 0 : -1
  }

  private present(drawn: ControlsResource, controls: TouchControlsComponent, elapsedMs: number): void {
    for (const [verb, { element, picture }] of drawn.buttons) {
      element.graphics.isVisible = true
      picture.frame.highlight = isHeld(controls, verb) ? 0 : -1
    }
    const { stick } = controls
    // It stays a moment: a player correcting their grip lifts and lands
    // again within a few frames, and a stick that blinks reads as a glitch.
    drawn.stickIdleMs = stick ? 0 : drawn.stickIdleMs + elapsedMs
    const shown = drawn.stickIdleMs < STICK_HIDE_DELAY_MS
    drawn.base.element.graphics.isVisible = shown
    drawn.knob.element.graphics.isVisible = shown
    if (!stick) return
    centre(drawn.base, stick.origin.x, stick.origin.y, drawn.layout)
    centre(drawn.knob, stick.origin.x + stick.knob.x, stick.origin.y + stick.knob.y, drawn.layout)
  }

  /** Off the screen for as long as the controls are taken; what was drawn is kept. */
  private hide(scene: Scene): void {
    const drawn = resources.get(scene)
    if (!drawn) return
    drawn.stickIdleMs = STICK_HIDE_DELAY_MS
    for (const { element } of elementsOf(drawn)) element.graphics.isVisible = false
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
    for (const { element } of elementsOf(drawn)) element.kill()
    resources.delete(scene)
  }
}

function draw(scene: Scene, name: string, picture: TouchPicture, at = vec(0, 0)): Drawn {
  const element = new ScreenElement({ name, pos: at, z: Z, anchor: vec(0, 0) })
  element.graphics.use(picture.graphic)
  scene.add(element)
  return { element, picture }
}

function elementsOf(drawn: ControlsResource): Drawn[] {
  return [...drawn.buttons.values(), drawn.base, drawn.knob]
}

/** The HUD slots make room for the button, also while the pause window hides it. */
function claimPauseButton(scene: Scene): void {
  const rect = pauseButtonRect(scene)
  if (!rect || rect === claimed.get(scene)) return
  const surface = sceneSurface(scene)
  if (!surface) return
  const { viewport, inset, ratio } = surface
  const k = uiScale(viewport)
  claimUi(scene, 'pause', toUiRect(rect, uiSafeArea(viewport, k, inset), k, ratio))
  claimed.set(scene, rect)
}

function isHeld(controls: TouchControlsComponent, verb: TouchButton): boolean {
  return controls.tapped.includes(verb) || controls.buttons.some((button) => button.verb === verb && button.on)
}

/** Put the middle of `drawn` at a point, on whole device pixels. */
function centre({ element, picture }: Drawn, x: number, y: number, { ratio }: TouchLayout): void {
  const at = (centre: number, size: number) => Math.round(centre * ratio - size / 2) / ratio
  element.pos.setTo(at(x, picture.frame.width), at(y, picture.frame.height))
}
