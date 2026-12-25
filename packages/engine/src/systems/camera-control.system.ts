import { type EventEmitter, type Scene, System, SystemType, vec, type World } from 'excalibur'
import {
  CameraFocusComponent,
  DragIntentComponent,
  PlayCameraComponent,
  PlayerSessionComponent,
  RuntimeModeComponent,
} from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { advancePlayCamera, cutPlayCamera, stepPlayCamera } from '../services/play-camera.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { scenePicture } from '../services/scene-ui.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { PLAY_ZOOM_MS } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * Camera pan and zoom for the editor scene, and the zoom of a run.
 *
 * Pan rides on the high-level drag gestures from
 * {@link PointerGestureSystem} (`POINTER_DRAG_{START,MOVE,END}`) so a
 * left-click-and-release on a tile no longer drifts into a pan — the
 * gesture system only emits `POINTER_DRAG_START` after the pointer
 * has crossed the drag threshold, by which point the press is
 * already disambiguated from a tap. `TileEditorSystem` listens to
 * the complementary `POINTER_TAP` for paint, so the two never
 * compete for the same press.
 *
 * A drag, though, they DO both want: with a brush armed it paints a
 * stroke instead of panning (TERRAIN.md §6.3). That one decision is
 * `resolveDragIntent`, taken once per gesture by `TileEditorSystem`
 * and read here off `DragIntentComponent` — see the pan handler.
 *
 * Zoom still rides on raw `pointer.on('wheel')` since the wheel
 * doesn't participate in tap/drag negotiation.
 *
 * For the length of a run the zoom is not free: it stands on a whole step
 * and eases to the next (`PlayCameraComponent`, see
 * `docs/concepts/runtime-modes.md` § The zoom of a run). The editor's own
 * zoom waits in that component and comes back when the run ends.
 *
 * Both emitters it subscribes to (the engine bus and the primary
 * pointer) outlive the scene, and both handlers steer
 * `engine.currentScene.camera` — whatever map is showing. So a handler
 * left behind by a switched-away map does not go quiet, it pans the
 * CURRENT camera a second time. `dispose` is what keeps room two from
 * scrolling twice as fast as room one; `retireScene` calls it.
 */
export class CameraControlSystem extends System {
  public readonly systemType = SystemType.Update

  private readonly subscriptions = new SubscriptionScope()

  private scene: Scene | null = null

  constructor(
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly mapResource: Pick<MapResource, 'mapData'>,
    /** Whether the person wants no animation; a change of step is then a cut. */
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) {
      super.onInitialize(world, scene)
    }

    this.scene = scene
    const engine = scene.engine
    const cut = () => cutPlayCamera(scene, this.mapResource.mapData)

    this.subscriptions.add(
      this.events.on(EngineEvent.POINTER_DRAG_MOVE, ({ deltaX, deltaY }) => {
        const scene = engine.currentScene
        // The drag router (TERRAIN.md §6.3). A one-finger drag either
        // moves the camera or paints a stroke, never both — and
        // `TileEditorSystem` is the one that can tell, so it writes the
        // answer to the session singleton at `POINTER_DRAG_START` and
        // this reads it. Absent component means pan, which is what a
        // scene with no editor (a run, a preview) always did.
        if ((SessionState.get(scene, DragIntentComponent)?.intent ?? 'pan') !== 'pan') return
        const camera = scene.camera
        const zoom = camera.zoom || 1
        camera.x -= deltaX / zoom
        camera.y -= deltaY / zoom
      }),

      engine.input.pointers.primary.on('wheel', (event) => {
        if (event.deltaY === 0 || isRunPaused(engine.currentScene)) return
        const camera = engine.currentScene.camera
        const direction = event.deltaY > 0 ? -1 : 1
        if (stepPlayCamera(engine.currentScene, direction)) return
        let zoom = camera.zoom
        zoom += direction * EDITOR_CONSTANTS.ZOOM_STEP
        if (zoom <= EDITOR_CONSTANTS.MIN_ZOOM) {
          zoom = EDITOR_CONSTANTS.MIN_ZOOM
        }
        camera.zoom = Math.round(zoom * 10) / 10
      }),

      SessionState.subscribe(scene, RuntimeModeComponent, (mode) => {
        const play = SessionState.get(scene, PlayCameraComponent)
        if (mode) {
          // A teleport has already planted the one it carried over.
          if (!play) {
            const { zoom, pos } = scene.camera
            const place = { mapId: this.mapResource.mapData.id, x: pos.x, y: pos.y }
            SessionState.set(scene, new PlayCameraComponent(zoom, 1, 1, place))
          }
          cut()
        } else if (play) {
          scene.camera.zoom = play.editorZoom
          this.giveBackPlace(scene, play.editorPlace)
          SessionState.unset(scene, PlayCameraComponent)
        }
      }),
      engine.screen.events.on('resize', cut),
      engine.screen.events.on('pixelratio', cut),
    )
  }

  /**
   * Look where the editor looked before the run. A run that ended on another
   * map has no such place there: `PlayerSystem` leaves the view on the hero.
   */
  private giveBackPlace(scene: Scene, place: PlayCameraComponent['editorPlace']): void {
    if (!place || place.mapId !== this.mapResource.mapData.id) return
    scene.camera.clearAllStrategies()
    scene.camera.pos = vec(place.x, place.y)
    SessionState.unset(scene, CameraFocusComponent)
    // The camera is the editor's already; the hero must not take it along.
    const session = SessionState.get(scene, PlayerSessionComponent)
    if (session) session.cameraLocked = false
  }

  public dispose(): void {
    this.subscriptions.closeAll()
  }

  public onUpdate(elapsedMs: number): void {
    if (!this.scene) return
    const play = SessionState.get(this.scene, PlayCameraComponent)
    if (!play) return
    // The project's choice or what the host covers changed; neither tells anybody.
    if (play.picture !== scenePicture(this.scene)) cutPlayCamera(this.scene, this.mapResource.mapData)
    if (play.elapsedMs >= PLAY_ZOOM_MS) return
    advancePlayCamera(this.scene, play, this.reducedMotion() ? PLAY_ZOOM_MS : elapsedMs)
  }
}
