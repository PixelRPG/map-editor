import {
  type EventEmitter,
  PointerButton,
  type PointerEvent,
  type PointerEventReceiver,
  PointerType,
  type Scene,
  System,
  SystemType,
  type World,
} from 'excalibur'
import { PausedComponent, PointerGestureSessionComponent } from '../components/index.ts'
import { type DragSource, EngineEvent, type EngineEventMap } from '../types/index.ts'
import { FINGER_STRAYS_PX } from '../services/finger-strays.ts'
import { areHandsTaken, whenMenuOverRunTurns } from '../services/menu-state.ts'
import { areToolsHere, isPlayedHere } from '../services/runtime-mode.ts'
import { isOnTouchControl } from '../services/scene-touch.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Screen-space distance (px) a pointer must travel while pressed
 * before a press is reinterpreted as a drag. Below this we treat
 * release as a tap. Matches GTK's default `Gtk.GestureDrag` drag
 * threshold (~8 px) at zoom 1; 5 keeps it slightly tighter for
 * editor precision. A finger in a run has {@link FINGER_STRAYS_PX}: it
 * answers a question or walks to a place, and children's fingers tremble.
 */
const DRAG_THRESHOLD_PX = 5

/**
 * Discriminates raw pointer events into high-level gestures.
 *
 * Mirrors the GTK4 gesture-claim mechanism (`Gtk.GestureClick` ⇄
 * `Gtk.GestureDrag`) inside the Excalibur input layer: a press is
 * tentatively a tap; once the pointer crosses {@link DRAG_THRESHOLD_PX}
 * of accumulated screen-space movement the press is reinterpreted
 * as a drag and `POINTER_TAP` is suppressed for that sequence.
 *
 * Emits four events on the engine's typed event bus:
 *
 * - {@link EngineEvent.POINTER_TAP} — press + release with no drag
 *   crossing. Carries the original press position. This is what
 *   tools (pencil paint, bucket fill, eyedropper, future
 *   selection-tool single-click) should listen to instead of raw
 *   `pointer.on('down')`. Without this layer a left-click-and-drag
 *   pan would also paint at the press tile because the tools
 *   reacted on `down` before drag intent was known.
 *
 *   The middle button makes none: it only ever moves the view. While
 *   editing the right one makes none either but
 *   {@link EngineEvent.POINTER_RIGHT_TAP}, so that it never paints.
 *
 * - {@link EngineEvent.POINTER_DRAG_START} — drag confirmed. Carries
 *   the original press position (the drag anchor), not where the
 *   threshold was crossed, so pan / future rect-select tools can
 *   compute deltas from a stable origin.
 *
 * - {@link EngineEvent.POINTER_DRAG_MOVE} — each subsequent
 *   pointer-move during a drag. Delta is INCREMENTAL (since the
 *   previous emit), matching how `CameraControlSystem` already
 *   chains pan increments.
 *
 * - {@link EngineEvent.POINTER_DRAG_END} — pointer-up or
 *   pointer-cancel during a drag, and a cancel of a finger that was held
 *   but did not move yet. Consumers should treat both the
 *   same: clean up drag-local state, no further deltas will arrive.
 *
 * The system intentionally does NOT swallow raw pointer events —
 * other systems can still subscribe to `pointer.on('move')` for
 * hover (e.g. `TileEditorSystem`'s hover-preview), `pointer.on('wheel')`
 * for zoom, etc. Only the press/release/drag triad is consolidated.
 *
 * It follows one finger at a time, the first that comes down, whichever
 * pointer id it has. What a second one means depends on the mode. Outside a
 * run it makes the touch a pinch, which belongs to the host: the gesture that
 * was under way is cancelled, and none begins before a finger comes down
 * alone. The host cannot do this for us, because every finger stays a pointer
 * of its own here whatever claims it there. In a run it is another thumb: with
 * one still resting on the glass, a tap by the other has to turn the page of a
 * text.
 *
 * A second button of the mouse gives up what the first one began.
 *
 * A press on an on-screen control of a run belongs to `TouchControlSystem`
 * and is no gesture. In a paused run there are none at all, and the one a
 * pause interrupts is cancelled.
 *
 * Gesture state lives on {@link PointerGestureSessionComponent} so
 * the system instance holds nothing but what it listens to.
 */
export class PointerGestureSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()

  constructor(private readonly events: EventEmitter<EngineEventMap>) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) {
      super.onInitialize(world, scene)
    }
    if (!SessionState.get(scene, PointerGestureSessionComponent)) {
      SessionState.set(scene, new PointerGestureSessionComponent())
    }

    const { pointers } = scene.engine.input
    this.subscriptions.add(
      SessionState.subscribe(scene, PausedComponent, (paused) => {
        if (paused && areHandsTaken(scene)) this.cancel(scene)
      }),
      whenMenuOverRunTurns(scene, () => this.cancel(scene)),
      pointers.on('down', (event) => this.press(scene, event)),
      this.events.on(EngineEvent.POINTER_LONG_PRESS, () => this.hold(scene)),
      pointers.on('move', (event) => this.follow(scene, event)),
      pointers.on('up', (event) => this.release(scene, event)),
      pointers.on('cancel', (event) => {
        if (sessionOf(scene)?.pointerId === event.pointerId) this.cancel(scene)
      }),
    )
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(_elapsed: number): void {
    // Gesture state is event-driven; no per-frame work.
  }

  private press(scene: Scene, event: PointerEvent): void {
    const session = sessionOf(scene)
    if (!session || !this.makesRoom(scene, session, event)) return
    if (areHandsTaken(scene)) return
    const { x, y } = event.screenPos
    if (isOnTouchControl(scene, x, y, event.pointerType)) return
    session.pointerId = event.pointerId
    session.pressX = session.lastX = x
    session.pressY = session.lastY = y
    session.dragging = false
    session.source = sourceOf(event)
    session.button = event.button
  }

  /** Whether a new gesture may begin with `event`. The one under way is given up where both cannot be. */
  private makesRoom(scene: Scene, session: PointerGestureSessionComponent, event: PointerEvent): boolean {
    const { pointers } = scene.engine.input
    if (areToolsHere(scene) && isAnotherDown(pointers, event.pointerId)) {
      this.cancel(scene)
      // A mouse makes no pinch. It takes over, also from a finger that a menu
      // kept from being heard as it lifted.
      return event.pointerType === PointerType.Mouse
    }
    if (session.pressX === null) return true
    if (session.pointerId !== event.pointerId) return !pointers.isDown(session.pointerId)
    // The same button again means that its release was never heard, and begins anew.
    if (session.button === event.button) return true
    this.cancel(scene)
    return false
  }

  private hold(scene: Scene): void {
    const session = sessionOf(scene)
    if (session && session.pressX !== null && !session.dragging) session.source = 'held'
  }

  private follow(scene: Scene, event: PointerEvent): void {
    const session = sessionOf(scene)
    if (session?.pointerId !== event.pointerId || session.pressX === null || session.pressY === null) return
    const { x, y } = event.screenPos
    if (x === session.lastX && y === session.lastY) return
    if (!session.dragging && Math.hypot(x - session.pressX, y - session.pressY) > dragsFrom(scene, session.source)) {
      session.dragging = true
      this.events.emit(EngineEvent.POINTER_DRAG_START, {
        screenPos: { x: session.pressX, y: session.pressY },
        source: session.source,
      })
    }
    if (session.dragging) {
      this.events.emit(EngineEvent.POINTER_DRAG_MOVE, {
        screenPos: { x, y },
        deltaX: x - session.lastX,
        deltaY: y - session.lastY,
      })
    }
    session.lastX = x
    session.lastY = y
  }

  private release(scene: Scene, event: PointerEvent): void {
    const session = sessionOf(scene)
    if (session?.pointerId !== event.pointerId) return
    // Excalibur hands out every "up" of a frame before every "move": a quick drag would be a tap where it began.
    this.follow(scene, event)
    if (session.dragging) {
      this.events.emit(EngineEvent.POINTER_DRAG_END, {
        screenPos: { x: event.screenPos.x, y: event.screenPos.y },
        cancelled: false,
      })
    } else if (session.pressX !== null && session.pressY !== null && session.source !== 'middle') {
      // Tap fires at the ORIGINAL press position, not the release —
      // a sub-threshold finger wobble shouldn't shift which tile
      // gets painted.
      const isMenu = session.source === 'right' && areToolsHere(scene)
      this.events.emit(isMenu ? EngineEvent.POINTER_RIGHT_TAP : EngineEvent.POINTER_TAP, {
        screenPos: { x: session.pressX, y: session.pressY },
        source: session.source,
      })
    }
    resetSession(session)
  }

  /** Gives up the gesture that is under way, if there is one. */
  private cancel(scene: Scene): void {
    const session = sessionOf(scene)
    if (!session) return
    if (session.dragging || session.source === 'held') {
      // A cancel says nothing about where; the last-known position
      // gives consumers a coherent end to clean up against.
      //
      // `cancelled: true` is what a brush stroke reads to tell this
      // apart from a release (§6.3).
      this.events.emit(EngineEvent.POINTER_DRAG_END, {
        screenPos: { x: session.lastX, y: session.lastY },
        cancelled: true,
      })
    }
    resetSession(session)
  }
}

const sessionOf = (scene: Scene) => SessionState.get(scene, PointerGestureSessionComponent)

/** Whether a pointer other than `pointerId` is pressed. */
function isAnotherDown(pointers: PointerEventReceiver, pointerId: number): boolean {
  return [...pointers.currentFramePointerDown].some(([id, down]) => down && id !== pointerId)
}

function resetSession(session: PointerGestureSessionComponent): void {
  session.pointerId = -1
  session.pressX = null
  session.pressY = null
  session.dragging = false
  session.source = 'mouse'
  session.button = PointerButton.Left
}

function dragsFrom(scene: Scene, source: DragSource): number {
  return source === 'finger' && isPlayedHere(scene) ? FINGER_STRAYS_PX : DRAG_THRESHOLD_PX
}

function sourceOf({ pointerType, button }: PointerEvent): DragSource {
  if (pointerType === PointerType.Touch) return 'finger'
  if (button === PointerButton.Right) return 'right'
  return button === PointerButton.Middle ? 'middle' : 'mouse'
}
