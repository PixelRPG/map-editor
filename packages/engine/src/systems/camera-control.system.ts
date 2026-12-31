import {
  type Camera,
  type EventEmitter,
  type Resolution,
  type Scene,
  System,
  SystemType,
  WheelDeltaMode,
  type WheelEvent,
  type World,
} from 'excalibur'
import { DragIntentComponent, PlayCameraComponent } from '../components/index.ts'
import { whenPlayTurns } from '../services/runtime-mode.ts'
import type { MapResource } from '../resource/MapResource.ts'
import {
  advancePlayCamera,
  cutPlayCamera,
  leavePlayCamera,
  newPlayCamera,
  stepPlayCamera,
} from '../services/play-camera.ts'
import { areHandsTaken } from '../services/menu-state.ts'
import { scenePicture } from '../services/scene-ui.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'
import { notchesOf, WheelZoom } from '../utils/zoom.ts'

/** The zoom after `notches` more of the wheel, in for a number above 0. */
export type ZoomByWheel = (zoom: number, notches: number) => number

function freely(): ZoomByWheel {
  const wheel = new WheelZoom({ min: EDITOR_CONSTANTS.MIN_ZOOM, max: EDITOR_CONSTANTS.MAX_ZOOM })
  return (zoom, notches) => wheel.turned(zoom, notches)
}

/** A wheel tells of lines, three for each notch. */
const NOTCH_LINES = 3

/**
 * Camera pan and zoom for the editor scene, and the zoom of a run.
 *
 * Pan rides on the high-level drag gestures from
 * {@link PointerGestureSystem} (`POINTER_DRAG_{START,MOVE,END}`) so a
 * left-click-and-release on a tile does not drift into a pan: the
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
 * doesn't participate in tap/drag negotiation. In the editor it goes by the
 * steps of the World page and keeps what lies under the pointer there.
 *
 * For the length of a run the zoom is not free: it stands on a whole step
 * and eases to the next (`PlayCameraComponent`, see
 * `docs/concepts/runtime-modes.md` § The zoom of a run), for the player who
 * zooms and for a group that parts. The editor goes on with the camera as the
 * run leaves it.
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
    /** The zoom of the editor after so many notches more; by default there is no page around the map. */
    private readonly byWheel: ZoomByWheel = freely(),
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
        if (event.deltaY === 0 || areHandsTaken(engine.currentScene)) return
        if (stepPlayCamera(engine.currentScene, event.deltaY > 0 ? -1 : 1)) return
        this.zoomByWheel(engine.currentScene.camera, engine.screen.resolution, event)
      }),

      whenPlayTurns(scene, (isPlayed) => {
        const play = SessionState.get(scene, PlayCameraComponent)
        if (isPlayed) {
          // A teleport or a save has already planted the one it carried over.
          if (!play) SessionState.set(scene, newPlayCamera(scene))
          cut()
        } else leavePlayCamera(scene)
      }),
      engine.screen.events.on('resize', cut),
      engine.screen.events.on('pixelratio', cut),
    )
  }

  private zoomByWheel(camera: Camera, { width, height }: Resolution, event: WheelEvent): void {
    const { deltaY, deltaMode, screenX, screenY } = event
    const notches = deltaMode === WheelDeltaMode.Pixel ? notchesOf(deltaY) : deltaY / NOTCH_LINES
    const zoom = this.byWheel(camera.zoom, -notches)
    if (zoom === camera.zoom) return
    const nearer = 1 / camera.zoom - 1 / zoom
    camera.zoom = zoom
    camera.x += (screenX - width / 2) * nearer
    camera.y += (screenY - height / 2) * nearer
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
    advancePlayCamera(this.scene, play, this.mapResource.mapData, elapsedMs, this.reducedMotion())
  }
}
