/**
 * What the zoom readout says of the camera of {@link EngineController}. Kept free of
 * any `@pixelrpg/gjs` / `gi://` import so it can be unit-tested under the
 * node target (the controller itself wraps the gi-bound engine widget and
 * can't run headlessly).
 */

/**
 * Whether a new camera zoom reads differently on the percent label. Compared
 * as shown, not by distance: the tail of an eased step moves in steps far below
 * one percent, and a distance would leave the label at 199% on a zoom of 2.
 */
export function shouldReportZoomChange(newZoom: number, lastReportedZoom: number): boolean {
  return Math.round(newZoom * 100) !== Math.round(lastReportedZoom * 100)
}

/**
 * Which zoom changes the readout tells: the ones somebody asked for. A run sets
 * its own zoom as it begins and on another map or surface; `cut` is another value
 * after each of these. As it ends the zoom stays, and is nothing to tell either.
 */
export class ZoomReport {
  private last = 1
  private cut: object | null = null

  isNews(zoom: number, cut: object | null): boolean {
    const byRun = cut !== this.cut
    this.cut = cut
    if (!byRun && !shouldReportZoomChange(zoom, this.last)) return false
    this.last = zoom
    return !byRun
  }
}
