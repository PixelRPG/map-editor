import { Actor, Engine as ExcaliburEngine, GraphicsComponent, type Scene, TransformComponent, vec } from 'excalibur'
import { BakedChunksComponent } from '../components/baked-chunks.component.ts'
import type { MapData } from '../types/data/MapData.ts'
import { pictureClockOf } from '../services/picture-clock.ts'
import { pictureOfPixels } from '../services/small-picture.ts'
import { MOOD_Z } from '../systems/mood.system.ts'
import { PICTURE_BORDER_Z } from '../systems/picture-border.system.ts'
import { StageError } from './stage.error.ts'
import type { PictureSize, StageCanvas, StagePicture } from './stage-canvas.ts'
import type { TileArea } from './tile-area.ts'

/** The longest side of a picture: 256 tiles of 16 pixels. */
const LONGEST_SIDE_PX = 4096

type Drawable = Pick<ExcaliburEngine, 'currentScene' | 'screen'>

/** A picture that is not in the game, held onto the map: `x` and `y` are the pixel of the map its top left corner is on. */
export interface HeldPicture extends StagePicture {
  readonly x: number
  readonly y: number
}

/** What a player has in front of them now, with hearts, buttons and the text box. */
export function pictureOfScreen(excalibur: Drawable, canvas: StageCanvas): StagePicture {
  bakeAtOnce(excalibur.currentScene)
  draw(excalibur)
  return canvas.read()
}

/**
 * `area` of the map as it is now, one pixel of a tile for one of the picture,
 * and without what lies over the map: hearts, buttons, the text box. What is
 * `held` onto it lies above everything there and in the same light. The run does
 * not notice.
 */
export function pictureOfArea(
  excalibur: Drawable,
  canvas: StageCanvas,
  area: TileArea,
  { tileWidth, tileHeight }: Pick<MapData, 'tileWidth' | 'tileHeight'>,
  held: readonly HeldPicture[] = [],
): StagePicture {
  const size = { width: area.columns * tileWidth, height: area.rows * tileHeight }
  const longest = Math.max(size.width, size.height)
  if (!(Math.min(size.width, size.height) > 0)) throw new StageError('There is no tile in this area')
  if (longest > LONGEST_SIDE_PX) {
    throw new StageError(`A picture is at most ${LONGEST_SIDE_PX} pixels long, and this area is ${longest}`)
  }
  const middle = vec(area.x * tileWidth + size.width / 2, area.y * tileHeight + size.height / 2)
  const { currentScene: scene } = excalibur
  const { camera } = scene
  const [pos, zoom] = [camera.pos.clone(), camera.zoom]
  const covering = hideWhatCovers(scene)
  const actors = held.flatMap((picture) => actorOf(picture) ?? [])
  for (const actor of actors) scene.world.add(actor)
  bakeAtOnce(scene)
  excalibur.screen.pushResolutionAndViewport()
  try {
    resize(excalibur, size)
    camera.pos = middle
    camera.zoom = 1
    draw(excalibur)
    return canvas.read()
  } finally {
    for (const actor of actors) scene.world.remove(actor, false)
    for (const graphics of covering) graphics.isVisible = true
    camera.pos = pos
    camera.zoom = zoom
    seeFromNow(excalibur)
    excalibur.screen.popResolutionAndViewport()
    excalibur.screen.applyResolutionAndViewport()
  }
}

/** Below the light of the map, so the night falls on it as well. */
function actorOf({ x, y, width, height, pixels }: HeldPicture): Actor | null {
  const words = new Uint32Array(Uint8Array.from(pixels).buffer)
  const graphic = pictureOfPixels({ words, width, height })
  if (!graphic) return null
  const actor = new Actor({ name: 'held-picture', pos: vec(x, y), anchor: vec(0, 0), z: MOOD_Z - 1 })
  actor.graphics.use(graphic)
  return actor
}

function resize({ screen }: Drawable, size: PictureSize): void {
  screen.resolution = { ...size }
  screen.viewport = { ...size }
  screen.applyResolutionAndViewport()
}

/** One half of Excalibur's frame, which has no public name. */
interface Draws {
  _draw(elapsedMs: number): void
}

/** Without a frame of time in it. */
function draw(excalibur: Drawable): void {
  seeFromNow(excalibur)
  ;(ExcaliburEngine.prototype as unknown as Draws)._draw.call(excalibur, 0)
}

/** What is out of sight is left out by where the camera was in the picture before, and that is long ago here. */
function seeFromNow({ currentScene: { camera } }: Pick<Drawable, 'currentScene'>): void {
  camera.pos.clone(camera.drawPos)
}

/**
 * From now on the frames of `excalibur` are not drawn, which is most of what
 * they cost, until somebody asks for a picture. Figures go on with their steps
 * all the same: Excalibur counts those while it draws. So do pictures that move
 * by themselves; only a cell that names an animation stands still.
 */
export function drawOnRequest(excalibur: ExcaliburEngine): void {
  let frame = 0
  ;(excalibur as unknown as Draws)._draw = (elapsedMs) => {
    frame++
    seeFromNow(excalibur)
    pictureClockOf(excalibur.graphicsContext).ms += elapsedMs
    for (const entity of excalibur.currentScene.world.entities) entity.get(GraphicsComponent)?.update(elapsedMs, -frame)
  }
}

/** The ground is drawn in pieces, a few with each frame. This picture is the only one there will be. */
function bakeAtOnce({ tileMaps }: Scene): void {
  for (const tileMap of tileMaps) {
    const baked = tileMap.get(BakedChunksComponent)
    if (baked) baked.budgetMs = Number.POSITIVE_INFINITY
  }
}

/** Everything from the border of the picture on upwards lies over the map and not on it. */
function hideWhatCovers({ world }: Scene): GraphicsComponent[] {
  const covering = world.entities.flatMap((entity) => {
    const graphics = entity.get(GraphicsComponent)
    const isOver = (entity.get(TransformComponent)?.globalZ ?? 0) >= PICTURE_BORDER_Z
    return graphics?.isVisible && isOver ? [graphics] : []
  })
  for (const graphics of covering) graphics.isVisible = false
  return covering
}
