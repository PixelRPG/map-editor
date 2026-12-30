import { type Graphic, type Scene, ScreenElement, vec } from 'excalibur'
import { type PixelRows, pixelPicture } from './pixel-picture.ts'
import { DARK_EDGE, PLAYER_COLOURS } from './player-colours.ts'

/** Whoever cannot tell the colours reads the number. */
const DIGITS: readonly (readonly string[])[] = [
  ['.d.', 'dd.', '.d.', '.d.', 'ddd'],
  ['dd.', '..d', '.d.', 'd..', 'ddd'],
  ['dd.', '..d', '.d.', '..d', 'dd.'],
  ['d.d', 'd.d', 'ddd', '..d', '..d'],
]
/** What is read best on each colour. */
const DIGIT_COLOURS = [DARK_EDGE, DARK_EDGE, DARK_EDGE, '#ffffff'] as const

/** Pixels of the picture, each side. */
const PICTURE_SIZE = 7
/** UI pixels, each side: as large as in the rows of a menu, or a small screen shows a dot and no number. */
export const PLATE_SIZE = 2 * PICTURE_SIZE

/** The plate with the number of a player, to know them by in a menu. `null` where nothing can be drawn. */
export function playerPlateGraphic(number: number): Graphic | null {
  return pixelPicture(playerPlateRows(number))
}

/** The picture of {@link playerPlateGraphic}, 7 pixels each side: `#` the player's colour, `o` dark, `d` the number, `.` open. */
export function playerPlateRows(number: number): PixelRows {
  return {
    rows: ['.ooooo.', ...DIGITS[number - 1].map((row) => `o#${row.replaceAll('.', '#')}#o`), '.ooooo.'],
    colours: { '#': PLAYER_COLOURS[number - 1], o: DARK_EDGE, d: DIGIT_COLOURS[number - 1] },
  }
}

/**
 * The plate of a player on the screen, beside what is theirs alone: a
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
