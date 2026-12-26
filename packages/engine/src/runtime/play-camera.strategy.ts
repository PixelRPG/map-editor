import { type Actor, type Camera, type CameraStrategy, type Engine, type Scene, type Vector, vec } from 'excalibur'

import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { actorFoot, type FootPoint } from '../services/actor-tile.ts'
import { clearOfButtons, groundAround } from '../services/clear-of-buttons.ts'
import { type PlayView, readPlayView } from '../services/play-camera.ts'
import { buttonsOverMap } from '../services/scene-touch.ts'
import { scenePixelRatio } from '../services/scene-ui.ts'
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
 * inside the map, but for the step it gives way to a button that lies over the
 * hero's own corner (`services/clear-of-buttons.ts`).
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

  private readonly feet: FootPoint = { x: 0, y: 0 }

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
    return this.follow(target, camera)
  }

  /** Stand on the hero, and beside them where a button would lie on the ground around them. */
  private follow(hero: Actor, camera: Camera): Vector {
    const { x, y } = hero.center
    this.place(x, y, true)
    return this.giveWay(hero, camera)
  }

  private lookAt(focus: CameraFocusComponent, hero: Actor, camera: Camera, elapsedMs: number): Vector {
    const { tile } = this.map
    // Clamped BEFORE the ease as well: easing towards a point outside the
    // map would hit the edge early and stand still for the rest of it.
    const isHero = focus.tileX === null && focus.tileY === null
    const x = focus.tileX === null ? hero.center.x : (focus.tileX + 0.5) * tile.width
    const y = focus.tileY === null ? hero.center.y : (focus.tileY + 0.5) * tile.height

    if (focus.fromX === null || focus.fromY === null) {
      // The first frame belongs to the step that set the focus; time counts
      // from the next one, exactly like the sequencer's own timer.
      focus.fromX = camera.pos.x - this.view.offsetX
      focus.fromY = camera.pos.y - this.view.offsetY
    } else if (focus.elapsedMs < focus.easeMs) {
      focus.elapsedMs += elapsedMs
    }

    const done = focus.elapsedMs >= focus.easeMs || this.reducedMotion()
    if (isHero) this.follow(hero, camera)
    else this.place(x, y, done)
    if (done) return this.at
    // Not clamped once more: it may begin beside the edge, where a button made it give way.
    const progress = easeProgress(focus.elapsedMs, focus.easeMs)
    const [fromX, fromY] = [focus.fromX + this.view.offsetX, focus.fromY + this.view.offsetY]
    this.at.x = fromX + (this.at.x - fromX) * progress
    this.at.y = fromY + (this.at.y - fromY) * progress
    return this.at
  }

  /** `settled`: no ease of the focus is running. With the zoom at rest too, the view goes on whole device pixels. */
  private place(x: number, y: number, settled: boolean): Vector {
    const { width, height, left, top } = this.map.area
    const view = this.view
    const play = settled ? this.restingZoom() : null
    if (play) {
      this.at.x = restCameraAxis(x, width, view.width, play.toK, left) + view.offsetX
      this.at.y = restCameraAxis(y, height, view.height, play.toK, top) + view.offsetY
    } else {
      this.at.x = clampCameraAxis(x, width, view.width, left) + view.offsetX
      this.at.y = clampCameraAxis(y, height, view.height, top) + view.offsetY
    }
    return this.at
  }

  private restingZoom(): PlayCameraComponent | null {
    const play = SessionState.get(this.scene, PlayCameraComponent)
    return play && play.elapsedMs >= PLAY_ZOOM_MS ? play : null
  }

  /** Move `at` past the edge of the map as far as the buttons ask for, in whole device pixels. */
  private giveWay(hero: Actor, camera: Camera): Vector {
    const buttons = buttonsOverMap(this.scene)
    const { area, tile } = this.map
    if (buttons.length === 0 || !(area.width > 0) || !(area.height > 0)) return this.at
    const screen = this.scene.engine.screen.resolution
    const { zoom } = camera
    const map = { x: area.left ?? 0, y: area.top ?? 0, width: area.width, height: area.height }
    const ground = groundAround(actorFoot(hero, this.feet), map, tile)
    const move = clearOfButtons({
      ground: {
        x: (ground.x - this.at.x) * zoom + screen.width / 2,
        y: (ground.y - this.at.y) * zoom + screen.height / 2,
        width: ground.width * zoom,
        height: ground.height * zoom,
      },
      buttons,
      screen,
      tile: { width: tile.width * zoom, height: tile.height * zoom },
    })
    const k = zoom * scenePixelRatio(this.scene)
    this.at.x -= Math.round((move.x / zoom) * k) / k
    this.at.y -= Math.round((move.y / zoom) * k) / k
    return this.at
  }
}
