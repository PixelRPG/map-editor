import { Component } from 'excalibur'
import type { GamePicture } from '../services/game-picture.ts'
import { PLAY_ZOOM_MS } from '../utils/play-camera.ts'

/**
 * The zoom of a run, on the session singleton for as long as the run lasts.
 * Steps are whole device pixels per game pixel; at rest the camera zoom is
 * `toK` divided by the pixel ratio. `services/play-camera.ts` writes it,
 * `CameraControlSystem` runs its transitions.
 *
 * Runtime only: it has no `ComponentSpec`, so it is never saved and never
 * sent. See `docs/concepts/runtime-modes.md` § The zoom of a run.
 */
export class PlayCameraComponent extends Component {
  /** How far the player may go; both are recomputed with `restK`. */
  public minK = 1
  public maxK = 1
  /** Where the running transition started; fractional when it interrupted another. */
  public fromK = 1
  /** Time into the transition; at rest from `PLAY_ZOOM_MS` on. */
  public elapsedMs = PLAY_ZOOM_MS
  /** Another object after every cut, so a zoom the run set itself is told from a step somebody asked for. */
  public cut: object = {}
  /** The fixed picture the steps were computed for; `null` = the whole surface. */
  public picture: GamePicture | null = null

  /**
   * @param editorZoom the zoom the editor gets back when the run ends
   * @param restK the step this surface and map ask for
   * @param toK the step the camera is on, or on its way to; `toK - restK` is the player's wish
   * @param editorPlace where the editor looked, and on which map
   */
  constructor(
    public readonly editorZoom: number,
    public restK = 1,
    public toK = 1,
    public readonly editorPlace: { mapId: string; x: number; y: number } | null = null,
  ) {
    super()
  }
}
