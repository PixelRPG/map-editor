import { Component } from 'excalibur'
import type { GamePicture } from '../services/game-picture.ts'
import { type GroupCamera, newGroupCamera } from '../utils/group-camera.ts'

/**
 * The camera of a run, on the session singleton for as long as the run lasts.
 * Steps are whole device pixels per game pixel. `wishK` is what the player
 * chose; `group` is where the camera is with it and with everybody who plays in
 * the picture. `services/play-camera.ts` writes the steps, `CameraControlSystem`
 * the zoom of `group`, `PlayCameraStrategy` its place.
 *
 * Runtime only: it has no `ComponentSpec`, so it is never saved and never
 * sent. See `docs/concepts/runtime-modes.md` § The zoom of a run.
 */
export class PlayCameraComponent extends Component {
  /** How far the player may go, and how far a group may push the camera; all are recomputed with `restK`. */
  public minK = 1
  public maxK = 1
  public widestK = 1
  /** Another object after every zoom the run set itself, so it is told from a step somebody asked for. */
  public cut: object = {}
  /** Whether the running zoom is for the group and not for the player who asked. */
  public isZoomForGroup = false
  /** The fixed picture the steps were computed for; `null` = the whole surface. */
  public picture: GamePicture | null = null
  public readonly group: GroupCamera = newGroupCamera()

  /**
   * @param editorZoom the zoom the editor gets back when the run ends
   * @param restK the step this surface and map ask for
   * @param wishK the step the player wants; `wishK - restK` is what they took away from it
   * @param editorPlace where the editor looked, and on which map
   */
  constructor(
    public readonly editorZoom: number,
    public restK = 1,
    public wishK = 1,
    public readonly editorPlace: { mapId: string; x: number; y: number } | null = null,
  ) {
    super()
  }
}
