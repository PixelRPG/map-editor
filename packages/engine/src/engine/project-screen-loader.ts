import { Loader } from 'excalibur'

/** How long opening may take before something says that it goes on. */
const QUIET_MS = 1000
const BAR = { width: 160, height: 4, moving: 48 }
/** Reads on a light and on a dark page. */
const BAR_BACK = 'rgba(128, 128, 128, 0.35)'
const BAR_FRONT = 'rgba(128, 128, 128, 0.9)'

/**
 * Excalibur's loading screen without its picture and without the wait at its
 * end. It comes up at every opening of a map, so it shows what lies behind the
 * canvas, and only a long wait gets a thin bar. A `Loader` also stays up
 * for its play button after everything has loaded: with the button suppressed
 * that is 700 ms of nothing, counted on the game clock, which takes a frame of
 * more than 200 ms for 1 ms. Slow first frames made seconds out of it.
 */
export class ProjectScreenLoader extends Loader {
  private since = Date.now()

  public override async onBeforeLoad(): Promise<void> {
    this.since = Date.now()
    await super.onBeforeLoad()
  }

  public override onDraw(ctx: CanvasRenderingContext2D): void {
    const width = this.engine.canvasWidth / this.engine.pixelRatio
    const height = this.engine.canvasHeight / this.engine.pixelRatio
    ctx.clearRect(0, 0, width, height)
    const waited = Date.now() - this.since
    if (waited < QUIET_MS) return
    const x = (width - BAR.width) / 2
    const y = (height - BAR.height) / 2
    ctx.fillStyle = BAR_BACK
    ctx.fillRect(x, y, BAR.width, BAR.height)
    ctx.fillStyle = BAR_FRONT
    // To and fro: the whole project is one resource, so nothing tells how far it is.
    const swing = (1 - Math.cos((waited - QUIET_MS) / 400)) / 2
    ctx.fillRect(x + (BAR.width - BAR.moving) * swing, y, BAR.moving, BAR.height)
  }

  public override async onUserAction(): Promise<void> {
    // `Loader.dispose` needs the button's elements, which this call creates.
    this.hidePlayButton()
  }
}
