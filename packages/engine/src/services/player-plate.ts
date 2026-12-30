import { type Scene, ScreenElement, vec } from 'excalibur'
import { playerPlateGraphic } from './hero-ring.ts'

/** Pixels of the picture, each side. */
const PICTURE_SIZE = 7
/** UI pixels, each side: as large as in the rows of a menu, or a small screen shows a dot and no number. */
export const PLATE_SIZE = 2 * PICTURE_SIZE

/**
 * The plate of a player's ring on the screen, beside what is theirs alone: a
 * text only they read on, their bag. `x` and `y` in device pixels, `k` of them per UI pixel.
 * `null` where nothing can be drawn.
 */
export function addPlayerPlate(
  scene: Scene,
  number: number,
  { x, y, k, ratio, z }: { x: number; y: number; k: number; ratio: number; z: number },
): ScreenElement | null {
  const graphic = playerPlateGraphic(number)
  if (!graphic) return null
  const size = ((PLATE_SIZE / PICTURE_SIZE) * k) / ratio
  const scale = vec(size, size)
  const plate = new ScreenElement({ name: 'player-plate', pos: vec(x / ratio, y / ratio), z, anchor: vec(0, 0), scale })
  plate.graphics.use(graphic)
  scene.add(plate)
  return plate
}
