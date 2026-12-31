import Gtk from '@girs/gtk-4.0'
import { EDITOR_CONSTANTS, PinchToBorder, restInside, type ZoomRange } from '@pixelrpg/engine'

import { type ControlTouchHost, fingersOf } from './control-touch.ts'
import { beginTwoFinger, pinchStep, stepTwoFinger, twoFingerDidMove, type TwoFingerState } from './touch-gesture.ts'

/** What the gesture needs from the engine widget that owns it. */
export interface PinchZoomHost extends ControlTouchHost {
  /** Whether a run is on: its camera follows the hero and zooms in whole steps. */
  isPlaying(): boolean
  /** Zoom a run one step in (above 0) or out (below 0). */
  stepPlayZoom(direction: number): void
  /** Current camera zoom, or null before the engine is running. */
  getCameraZoom(): number | null
  /** Set the zoom while holding the world point under a screen position still. */
  zoomAboutPoint(zoom: number, screenX: number, screenY: number): void
  /** Move the camera by a screen-pixel offset, the way a drag pans it. */
  panCameraBy(screenDeltaX: number, screenDeltaY: number): void
  /** How far one may zoom, where it is not as on a map. */
  zoomRange?(): ZoomRange
  /** The zoom beyond which a pinch leads to another page, `null` for none. */
  borderOut?(): number | null
  /** A pinch pulls at that border, or is over it, with the fingers around this point. */
  cameToBorder?(at: 'reached' | 'through', x: number, y: number): void
}

const ZOOM_RANGE: ZoomRange = { min: EDITOR_CONSTANTS.MIN_ZOOM, max: EDITOR_CONSTANTS.MAX_ZOOM }

/**
 * The two-finger canvas gesture: pinch to zoom, drag to pan, and a
 * spring to the nearest whole-pixel zoom when the fingers leave. In a
 * run it only asks for the next zoom step.
 *
 * Zoom otherwise rides the scroll wheel, the `+` / `-` / `<Primary>0`
 * accelerators and the "⋯" menu — none of which a phone has, so the menu
 * was a touch user's only way to change zoom.
 *
 * `Gtk.GestureZoom` is a two-finger gesture, so it does not compete with
 * the one-finger drag the camera pans on: a `GtkGestureSingle` bails out
 * the moment a second contact arrives, and this gesture only begins once
 * one has. That split is the usual touch contract — one finger moves the
 * map, two fingers scale AND move it.
 *
 * Both halves are driven from `Gtk.Gesture::update` rather than
 * `scale-changed`: two fingers that travel without spreading never
 * change the scale, so a pan hung off `scale-changed` would simply not
 * fire. `update` runs on every processed event, and
 * `get_scale_delta()` carries the same number `scale-changed` would
 * have passed.
 *
 * The decisions themselves — how a cumulative scale becomes a zoom, how
 * far the midpoint moved, where the spring lands — are in
 * `touch-gesture.ts` and unit-tested there.
 */
export function attachPinchZoom(widget: Gtk.Widget, host: PinchZoomHost): Gtk.GestureZoom {
  const gesture = new Gtk.GestureZoom()
  let state: TwoFingerState | null = null
  let travel = 0
  let border = new PinchToBorder(1, null, -1)
  let isAtBorder = false
  /** The gesture's scale when a run was last asked to step; `null` for an editor's gesture. */
  let steppedAt: number | null = null

  const range = () => host.zoomRange?.() ?? ZOOM_RANGE

  const centreOf = (): [number, number] => {
    // Anchor on the point between the fingers, not the viewport centre:
    // on a phone the thing being zoomed is whatever is under the pinch,
    // and centre-anchored scaling slides it out from under them. Falls
    // back to the centre when GTK cannot report a bounding box.
    const [hasCentre, centreX, centreY] = gesture.get_bounding_box_center()
    if (hasCentre) return [centreX, centreY]
    return [widget.get_allocated_width() / 2, widget.get_allocated_height() / 2]
  }

  gesture.connect('begin', () => {
    // One thumb steers while the other presses: no pinch, and nobody else's
    // swipe either (see `control-touch.ts`).
    if (host.ownsFingers(fingersOf(gesture))) {
      state = null
      gesture.set_state(Gtk.EventSequenceState.CLAIMED)
      return
    }
    const [centreX, centreY] = centreOf()
    state = beginTwoFinger(host.getCameraZoom() ?? 1, centreX, centreY)
    travel = 0
    border = new PinchToBorder(state.zoomAtBegin, host.borderOut?.() ?? null, -1)
    isAtBorder = false
    steppedAt = host.isPlaying() ? 1 : null
    // Keeps the swipes of the widgets around the canvas off both fingers. It
    // does not end the engine's one-finger drag: the event bridge reads the
    // raw touch stream, which a claim does not cut. `PointerGestureSystem`
    // ends that one itself when the second finger lands.
    gesture.set_state(Gtk.EventSequenceState.CLAIMED)
  })

  gesture.connect('update', () => {
    if (!state) return
    if (steppedAt !== null) {
      const scale = gesture.get_scale_delta()
      const direction = pinchStep(steppedAt, scale)
      if (direction === 0) return
      steppedAt = scale
      host.stepPlayZoom(direction)
      return
    }
    const [centreX, centreY] = centreOf()
    const step = stepTwoFinger(state, gesture.get_scale_delta(), centreX, centreY, range())
    state = step.state
    const { zoom, at } = border.to(step.zoom, host.borderOut?.() ?? null)
    host.zoomAboutPoint(zoom, step.anchorX, step.anchorY)
    if (step.panX !== 0 || step.panY !== 0) {
      travel += Math.hypot(step.panX, step.panY)
      host.panCameraBy(step.panX, step.panY)
    }
    const isNews = at === 'through' || (at === 'reached' && !isAtBorder)
    isAtBorder = at !== null
    if (at === 'through') state = null
    if (at && isNews) host.cameToBorder?.(at, centreX, centreY)
  })

  // Spring to a whole-pixel scale once the fingers are gone. A pinch
  // lands on an arbitrary fraction, and 16 px tiles resampled onto a
  // fractional grid shimmer and grow and lose their one-pixel seams.
  // Snapping on release keeps the gesture continuous while it is live
  // and the artwork honest the rest of the time.
  // Two fingers that rested still and left again were a two-finger TAP
  // — undo, handled by `multi-finger-tap.ts`. This gesture begins for
  // that too, and springing on its end would yank a deliberate 1.2x
  // zoom to 1x every time the user undid something.
  const settle = () => {
    const began = state
    const travelled = travel
    state = null
    travel = 0
    const zoom = host.getCameraZoom()
    if (zoom === null || began === null || steppedAt !== null) return
    const out = host.borderOut?.() ?? null
    const isPulling = out !== null && zoom < out
    if (!isPulling && !twoFingerDidMove(travelled, began.zoomAtBegin, zoom)) return
    const snapped = restInside(zoom, out, range())
    if (snapped === zoom) return
    const [centreX, centreY] = centreOf()
    host.zoomAboutPoint(snapped, centreX, centreY)
  }

  gesture.connect('end', settle)
  gesture.connect('cancel', settle)

  widget.add_controller(gesture)
  return gesture
}
