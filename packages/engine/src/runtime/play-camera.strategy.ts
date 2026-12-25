import { type Actor, type Camera, type CameraStrategy, type Engine, type Scene, type Vector, vec } from 'excalibur'

import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { type PlayView, readPlayView } from '../services/play-camera.ts'
import {
  clampCameraAxis,
  easeProgress,
  type Extent,
  type MapArea,
  PLAY_ZOOM_MS,
  restCameraAxis,
} from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'

/** What {@link PlayCameraStrategy} has to know about the map it films. */
export interface PlayCameraMap {
  readonly id: string
  /** The whole map in world pixels; an axis of 0 is not clamped. */
  readonly area: MapArea
  /** Size of one tile in world pixels. */
  readonly tile: Extent
}

/**
 * The run camera: follow the hero, or look at the scene's
 * {@link CameraFocusComponent} while one is there — and either way stay
 * inside the map.
 *
 * One strategy rather than excalibur's `lockToActor` with a second one
 * behind it, because the focus has to know where the camera WAS to ease
 * away from there, and `lockToActor` has already overwritten that by the
 * time a later strategy runs.
 *
 * The clamp replaces excalibur's `LimitCameraBoundsStrategy`, which has no
 * case for a map narrower than the view: there both of its branches resolve
 * to `left + halfDrawWidth`, so a small interior room is pushed against the
 * top-left of the window instead of sitting in the middle of it. The
 * arithmetic, including that third case, is in `utils/play-camera.ts`.
 *
 * Strategies run after every system of the frame, so a focus set or removed
 * by a system counts in that same frame.
 */
export class PlayCameraStrategy implements CameraStrategy<Actor> {
  /** The answer, reused: the camera copies out of it before the next frame writes it. */
  private readonly at: Vector = vec(0, 0)
  private readonly view: PlayView = { width: 0, height: 0, offsetX: 0, offsetY: 0 }

  constructor(
    public target: Actor,
    private readonly scene: Scene,
    private readonly map: PlayCameraMap,
    private readonly reducedMotion: () => boolean = () => false,
  ) {}

  action = (target: Actor, camera: Camera, engine: Engine, elapsedMs: number): Vector => {
    readPlayView(this.scene, engine, this.view)
    const focus = SessionState.get(this.scene, CameraFocusComponent)
    if (focus?.mapId === this.map.id) return this.lookAt(focus, target, camera, elapsedMs)

    const { x, y } = target.center
    return this.place(x, y, true)
  }

  private lookAt(focus: CameraFocusComponent, hero: Actor, camera: Camera, elapsedMs: number): Vector {
    const { area, tile } = this.map
    // Clamped BEFORE the ease as well: easing towards a point outside the
    // map would hit the edge early and stand still for the rest of it.
    const x = focus.tileX === null ? hero.center.x : (focus.tileX + 0.5) * tile.width
    const y = focus.tileY === null ? hero.center.y : (focus.tileY + 0.5) * tile.height
    const toX = clampCameraAxis(x, area.width, this.view.width, area.left)
    const toY = clampCameraAxis(y, area.height, this.view.height, area.top)

    if (focus.fromX === null || focus.fromY === null) {
      // The first frame belongs to the step that set the focus; time counts
      // from the next one, exactly like the sequencer's own timer.
      focus.fromX = camera.pos.x - this.view.offsetX
      focus.fromY = camera.pos.y - this.view.offsetY
    } else if (focus.elapsedMs < focus.easeMs) {
      focus.elapsedMs += elapsedMs
    }

    const done = focus.elapsedMs >= focus.easeMs || this.reducedMotion()
    const progress = done ? 1 : easeProgress(focus.elapsedMs, focus.easeMs)
    return this.place(focus.fromX + (toX - focus.fromX) * progress, focus.fromY + (toY - focus.fromY) * progress, done)
  }

  /** `settled`: no ease of the focus is running. With the zoom at rest too, the view goes on whole device pixels. */
  private place(x: number, y: number, settled: boolean): Vector {
    const { width, height, left, top } = this.map.area
    const view = this.view
    const play = settled ? SessionState.get(this.scene, PlayCameraComponent) : null
    if (play && play.elapsedMs >= PLAY_ZOOM_MS) {
      this.at.x = restCameraAxis(x, width, view.width, play.toK, left) + view.offsetX
      this.at.y = restCameraAxis(y, height, view.height, play.toK, top) + view.offsetY
    } else {
      this.at.x = clampCameraAxis(x, width, view.width, left) + view.offsetX
      this.at.y = clampCameraAxis(y, height, view.height, top) + view.offsetY
    }
    return this.at
  }
}
