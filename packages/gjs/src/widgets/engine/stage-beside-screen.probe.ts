/** The widget half of `stage-beside-screen.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
// What Excalibur asks a page for; the app has it from its own first line.
import '@gjsify/dom-elements/register'
import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Engine as CoreEngine } from '@pixelrpg/engine'
import { FRAME_MS, openStage, type StagePicture } from '@pixelrpg/engine/stage'
import { until } from '@pixelrpg/engine/until'

import { hasDisplay, pngDir } from '../editor/pixel-probe.ts'
import { Engine } from './engine.ts'

/** Whether a map can be drawn in a window here. Without GL the canvas would wait for it, and say so only much later. */
export function hasGl(): boolean {
  if (!hasDisplay()) return false
  try {
    return Gdk.Display.get_default()?.create_gl_context().realize() ?? false
  } catch {
    return false
  }
}

const SCREEN = { width: 640, height: 480 }
/** Zero would let the clock measure the time itself. */
const NO_TIME_MS = 1e-6
/** What a graphics card and the canvas may round differently in one colour of a pixel. */
const ROUNDING = 24
/** The side of a figure on the screen. */
const SQUARE = 32
const BESIDE = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const))

/**
 * A new game on `map` after each of `moments` (counted in frames), once on a
 * real screen and once on the stage: how far the two are apart, 0 to 1.
 */
export async function differences(path: string, map: string, moments: readonly number[]): Promise<number[]> {
  const project = GLib.canonicalize_filename(path, null)
  const shown = await onScreen(project, map, moments)
  const staged = await onStage(project, map, moments)
  return shown.map((picture, i) => {
    keep(`${moments[i]}-screen`, picture)
    keep(`${moments[i]}-stage`, staged[i])
    return worstSquare(picture, staged[i])
  })
}

async function onStage(project: string, map: string, moments: readonly number[]): Promise<StagePicture[]> {
  const stage = await openStage(project, { screen: SCREEN })
  const pictures: StagePicture[] = []
  await stage.begin({ map })
  // The beginning is a frame, too.
  let gone = 1
  for (const moment of moments) {
    for (; gone < moment; gone++) await stage.pass(FRAME_MS)
    pictures.push(stage.look())
  }
  stage.close()
  return pictures
}

async function onScreen(project: string, map: string, moments: readonly number[]): Promise<StagePicture[]> {
  Adw.init()
  const widget = new Engine()
  const window = new Gtk.Window({
    default_width: SCREEN.width,
    default_height: SCREEN.height,
    decorated: false,
    child: widget,
  })
  window.present()
  await widget.initialize()
  await widget.loadProject(project)
  const core = widget.excalibur as CoreEngine
  const pass = steppedByHand(core)
  await core.newGame(map)
  const pictures: StagePicture[] = []
  let gone = 0
  for (const moment of moments) {
    await pass(moment - gone)
    gone = moment
    // The ground is baked in pieces, a few with each frame that is drawn.
    for (let i = 0; i < 30; i++) await widget.captureCanvasPng()
    const png = await widget.captureCanvasPng()
    if (!png) throw new Error('the screen gave no picture')
    pictures.push(read(png))
  }
  window.destroy()
  return pictures
}

/** GTK goes on asking for frames, but time goes by only in those somebody asked for. */
function steppedByHand({ excalibur }: CoreEngine): (frames: number) => Promise<void> {
  const clock = excalibur.clock as unknown as { update(elapsedMs?: number): void }
  const update = clock.update.bind(clock)
  let left = 0
  let isStill = true
  clock.update = () => {
    isStill = left === 0
    if (isStill) return update(NO_TIME_MS)
    // Several in one frame of the screen, which would take its own time for each.
    for (const end = Math.max(0, left - 10); left > end; left--) update(FRAME_MS)
  }
  return async (frames) => {
    left = frames
    isStill = false
    await until(() => isStill)
  }
}

function read(png: Uint8Array): StagePicture {
  const loader = GdkPixbuf.PixbufLoader.new()
  loader.write(png)
  loader.close()
  const pixbuf = loader.get_pixbuf()
  if (!pixbuf) throw new Error('the picture of the screen cannot be read')
  const [width, height, stride] = [pixbuf.get_width(), pixbuf.get_height(), pixbuf.get_rowstride()]
  const bytes = pixbuf.get_pixels()
  const pixels = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) pixels.set(bytes.subarray(y * stride, y * stride + width * 4), y * width * 4)
  return { width, height, pixels }
}

/**
 * How much of the worst square of the picture is another picture: a hero who is
 * missing is little of the whole and most of the square they stood in. Somebody
 * between two pixels may be drawn on either, so a pixel is the same when the
 * other picture has it there or right beside.
 */
function worstSquare(a: StagePicture, b: StagePicture): number {
  if (a.width !== b.width || a.height !== b.height) return 1
  const squares = new Map<string, number>()
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (isNear(a, b, x, y) && isNear(b, a, x, y)) continue
      const square = `${Math.floor(x / SQUARE)},${Math.floor(y / SQUARE)}`
      squares.set(square, (squares.get(square) ?? 0) + 1)
    }
  }
  return Math.max(0, ...squares.values()) / SQUARE ** 2
}

function isNear(of: StagePicture, other: StagePicture, x: number, y: number): boolean {
  const { width, height } = of
  const i = (y * width + x) * 4
  const isAt = (atX: number, atY: number) => {
    if (atX < 0 || atY < 0 || atX >= width || atY >= height) return false
    const j = (atY * width + atX) * 4
    return [0, 1, 2].every((colour) => Math.abs(of.pixels[i + colour] - other.pixels[j + colour]) <= ROUNDING)
  }
  return isAt(x, y) || BESIDE.some(([dx, dy]) => isAt(x + dx, y + dy))
}

/** For the eye: both go into the folder `PIXELRPG_STAGE_PNG`, when it is given. */
function keep(name: string, { width, height, pixels }: StagePicture): void {
  const folder = pngDir('PIXELRPG_STAGE_PNG')
  if (!folder) return
  const rgb = GdkPixbuf.Colorspace.RGB
  GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(pixels), rgb, true, 8, width, height, width * 4).savev(
    `${folder}/${name}.png`,
    'png',
    [],
    [],
  )
}
