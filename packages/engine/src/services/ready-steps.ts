import { BEAT_MS, drawingOf, movedBy, type Movement, NEIGHBOURS_OF, pictureOf } from '@pixelrpg/drawing'
import { type ImageSource, Logger, type Sprite } from 'excalibur'
import type { ReadyMovement } from '../types/data/index.ts'
import { context2d } from './canvas-2d.ts'
import type { SpriteMovement } from './moving-sprite.ts'
import { type Cell, pictureSteps } from './picture-steps.ts'
import { pixelsOf } from './sheet-pixels.ts'

/** A tile of a picture, and where it is in it. */
export interface TileOfPicture {
  readonly sprite: Sprite
  readonly cell: Cell
}

/** Pixels as they are kept: one word each, so that two pictures are compared and copied at once. */
interface Words {
  readonly width: number
  readonly height: number
  readonly words: Uint32Array
}

interface WorkedOut {
  readonly way: string
  /** What it was made of. */
  readonly picture: Words
  readonly steps: Movement['steps']
  /** The pictures beside each other, without the one that is on the sheet. */
  readonly pictures: Words | null
  readonly canvas: HTMLCanvasElement | null
}

/**
 * The steps of the pictures that move in a ready-made way. They are on no sheet: they are worked out from the
 * picture when it is first shown, and again when somebody drew on it. Each sheet has one of these, so a stroke on
 * one picture leaves the steps of the others alone.
 */
export class ReadySteps {
  private readonly known = new Map<number, WorkedOut>()

  /**
   * How each of `tiles`, which are one picture, moves. Nothing is worked out before somebody asks one of them.
   * `id` is the picture's.
   */
  of(id: number, tiles: readonly TileOfPicture[], moves: ReadyMovement): (() => SpriteMovement | null)[] {
    let made: WorkedOut | null | undefined
    const workedOut = () => {
      if (made === undefined) made = this.workOutOrStand(id, tiles, moves.way)
      return made
    }
    return tiles.map((tile) => () => movementOf(tile, workedOut(), moves))
  }

  /** Somebody else's sheet may hold anything, and whatever it is, the map has to be drawn. */
  private workOutOrStand(...picture: Parameters<ReadySteps['workOut']>): WorkedOut | null {
    try {
      return this.workOut(...picture)
    } catch (error) {
      Logger.getInstance().warn(`A picture stands still: ${error}`)
      return null
    }
  }

  private workOut(id: number, tiles: readonly TileOfPicture[], way: ReadyMovement['way']): WorkedOut | null {
    const picture = wholeOf(tiles)
    if (!picture) return null
    const before = this.known.get(id)
    if (before?.way === way && isSame(before.picture, picture)) return before
    const made = { way, picture, ...stepsOf(picture, way, tiles[0].sprite.image) }
    this.known.set(id, made)
    return made
  }
}

function stepsOf({ width, height, words }: Words, way: ReadyMovement['way'], sheet: ImageSource) {
  const none = { steps: [], pictures: null, canvas: null }
  const movement = movedBy(drawingOf({ data: new Uint8Array(words.buffer), width, height }), way)
  if (!movement) return none
  const pictures: Words = {
    width: width * movement.pictures.length,
    height,
    words: new Uint32Array(words.length * movement.pictures.length),
  }
  movement.pictures.forEach((drawing, at) => {
    const { data } = pictureOf(drawing)
    lay({ width, height, words: new Uint32Array(data.buffer) }, pictures, at * width, 0)
  })
  return { steps: movement.steps, pictures, canvas: canvasOf(pictures, sheet) }
}

function movementOf(
  { sprite, cell }: TileOfPicture,
  made: WorkedOut | null,
  { way, speed = 'usual' }: ReadyMovement,
): SpriteMovement | null {
  if (!made?.pictures || !made.canvas) return null
  const { picture, pictures, canvas } = made
  const { x, y, width, height } = sprite.sourceView
  const at = { x: cell.x * width, y: cell.y * height, width, height }
  const inStep = (step: number) => ({ ...at, x: (step - 1) * picture.width + at.x })
  // The foot of a flower is a tile of its own, and stands still.
  if (!made.steps.some(({ picture: step }) => step > 0 && !isSamePart(picture, at, pictures, inStep(step)))) return null
  return {
    shown: made.steps.map(({ picture: step }) =>
      step === 0 ? { x: 0, y: 0 } : { x: inStep(step).x - x, y: at.y - y, from: canvas },
    ),
    steps: pictureSteps(
      made.steps.map(({ beats }) => ({ duration: beats * BEAT_MS[speed] })),
      NEIGHBOURS_OF[way],
      cell,
    ),
  }
}

/** A house has a hundred. A friend's sheet says how large its tiles are, and a picture has up to 64 by 64 of them. */
const LONGEST_SIDE = 256

/** The picture out of its tiles: on a sheet with lines between them they do not touch. `null` for one that is too large. */
function wholeOf(tiles: readonly TileOfPicture[]): Words | null {
  const [{ sprite }] = tiles
  const sheet = sprite.image.isLoaded && pixelsOf(sprite.image.image)
  if (!sheet) return null
  const { width, height } = sprite.sourceView
  const [columns, rows] = [
    1 + Math.max(...tiles.map(({ cell }) => cell.x)),
    1 + Math.max(...tiles.map((t) => t.cell.y)),
  ]
  const size = { width: columns * width, height: rows * height }
  if (![size.width, size.height].every((side) => Number.isInteger(side) && side > 0 && side <= LONGEST_SIDE))
    return null
  const whole = { ...size, words: new Uint32Array(size.width * size.height) }
  const from = { width: sheet.width, height: sheet.data.height, words: sheet.words }
  for (const { sprite: tile, cell } of tiles) {
    lay(from, whole, cell.x * width, cell.y * height, tile.sourceView)
  }
  return whole
}

interface Area {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

function lay(from: Words, to: Words, x: number, y: number, part: Area = { x: 0, y: 0, ...sizeOf(from) }): void {
  for (let row = 0; row < part.height; row++) {
    const at = (part.y + row) * from.width + part.x
    to.words.set(from.words.subarray(at, at + part.width), (y + row) * to.width + x)
  }
}

const sizeOf = ({ width, height }: Words) => ({ width, height })

const isSame = (one: Words, other: Words): boolean =>
  one.width === other.width && one.height === other.height && one.words.every((word, i) => word === other.words[i])

function isSamePart(one: Words, at: Area, other: Words, there: Area): boolean {
  for (let y = 0; y < at.height; y++) {
    for (let x = 0; x < at.width; x++) {
      const [a, b] = [(at.y + y) * one.width + at.x + x, (there.y + y) * other.width + there.x + x]
      if (one.words[a] !== other.words[b]) return false
    }
  }
  return true
}

function canvasOf({ width, height, words }: Words, sheet: ImageSource): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = width
  canvas.height = height
  const context = context2d(canvas)
  if (!context) return null
  const pixels = context.createImageData(width, height)
  pixels.data.set(new Uint8ClampedArray(words.buffer))
  context.putImageData(pixels, 0, 0)
  if (sheet.filtering) canvas.setAttribute('filtering', sheet.filtering)
  return canvas
}
