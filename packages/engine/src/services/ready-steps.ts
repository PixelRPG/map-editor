import { BEAT_MS, drawingOf, movedBy, type MovingStep, NEIGHBOURS_OF, pictureOf, withStep } from '@pixelrpg/drawing'
import { Logger, type Sprite } from 'excalibur'
import type { OwnMovement, ReadyMovement } from '../types/data/index.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import { isReadyMovement, isSmallEnough } from '../utils/picture-movement.ts'
import type { SpriteMovement } from './moving-sprite.ts'
import { type Cell, pictureSteps } from './picture-steps.ts'
import { areSameIn, areSameWords, layWords, type PixelWords } from './pixel-words.ts'
import { type CanvasPlace, SharedCanvas } from './shared-canvas.ts'
import { pixelsOf } from './sheet-pixels.ts'

/** A tile of a picture, and where it is in it. */
export interface TileOfPicture {
  readonly sprite: Sprite
  readonly cell: Cell
}

interface WorkedOut {
  /** The ready-made way, or the steps somebody drew. */
  readonly how: unknown
  /** What it was made of. */
  readonly picture: PixelWords
  /** Beats of a ready-made way; ms of steps somebody drew. */
  readonly steps: readonly MovingStep[]
  /** What the steps show, without the picture that is on the sheet. */
  readonly pictures: readonly PixelWords[]
  /** Where each of them is on the canvas, and room from before for more. */
  readonly places: readonly CanvasPlace[]
}

/**
 * The steps of the pictures that move in a ready-made way, or in steps somebody drew on the picture. They are on no
 * sheet: they are worked out from the picture when it is first shown, and again when somebody drew on it. Each sheet
 * has one of these, so a stroke on one picture leaves the steps of the others alone.
 */
export class ReadySteps {
  private readonly known = new Map<number, WorkedOut>()
  /** All of them on one, for a screen full of water has forty different pictures. */
  private canvas: SharedCanvas | null = null

  /**
   * How each of `tiles`, which are one picture, moves. Nothing is worked out before somebody asks one of them.
   * `id` is the picture's.
   */
  of(id: number, tiles: readonly TileOfPicture[], moves: ReadyMovement | OwnMovement): (() => SpriteMovement | null)[] {
    let made: WorkedOut | null | undefined
    const workedOut = () => {
      if (made === undefined) made = this.workOutOrStand(id, tiles, moves)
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

  private workOut(id: number, tiles: readonly TileOfPicture[], moves: ReadyMovement | OwnMovement): WorkedOut | null {
    const picture = wholeOf(tiles)
    if (!picture) return null
    const before = this.known.get(id)
    const how = isReadyMovement(moves) ? moves.way : moves.steps
    if (before && sameJsonValue(before.how, how) && areSameWords(before.picture, picture)) return before
    const { steps, pictures } = isReadyMovement(moves) ? stepsOf(picture, moves.way) : ownStepsOf(picture, moves)
    const places = this.laidOut(picture, pictures, before, tiles[0].sprite.image.filtering)
    const made = { how, picture, steps, pictures, places }
    this.known.set(id, made)
    return made
  }

  /** `pictures` on the canvas: where those of `before` were, or a long stroke would fill it. */
  private laidOut(
    { width, height }: PixelWords,
    pictures: readonly PixelWords[],
    before: WorkedOut | undefined,
    filtering: string | undefined,
  ): CanvasPlace[] {
    const free = before?.picture.width === width && before.picture.height === height ? before.places : []
    this.canvas ??= new SharedCanvas(filtering)
    const { canvas } = this
    const places = pictures.flatMap((picture, at) => {
      const place = free[at] ?? canvas.place(width, height)
      if (place) canvas.put(place, picture)
      return place ? [place] : []
    })
    return [...places, ...free.slice(places.length)]
  }
}

function stepsOf({ width, height, words }: PixelWords, way: ReadyMovement['way']) {
  const movement = movedBy(drawingOf({ data: new Uint8Array(words.buffer), width, height }), way)
  const pictures = (movement?.pictures ?? []).map((drawing) => {
    const { data } = pictureOf(drawing)
    return { width, height, words: new Uint32Array(data.buffer) }
  })
  return { steps: movement?.steps ?? [], pictures }
}

/** Each step is the picture with what somebody drew in it, and one in which they drew nothing is the picture itself. */
function ownStepsOf({ width, height, words }: PixelWords, { steps }: OwnMovement) {
  const picture = { data: new Uint8Array(words.buffer), width, height }
  const pictures: PixelWords[] = []
  const all = steps.map((step) => {
    const shown = withStep(picture, step)
    if (shown !== picture) pictures.push({ width, height, words: new Uint32Array(shown.data.buffer) })
    return { picture: shown === picture ? 0 : pictures.length, beats: step.duration }
  })
  return { steps: all, pictures }
}

function movementOf(
  { sprite, cell }: TileOfPicture,
  made: WorkedOut | null,
  moves: ReadyMovement | OwnMovement,
): SpriteMovement | null {
  if (!made || made.places.length < made.pictures.length) return null
  const { picture, pictures, places } = made
  const { x, y, width, height } = sprite.sourceView
  const at = { x: cell.x * width, y: cell.y * height, width, height }
  // The foot of a flower is a tile of its own, and stands still.
  if (pictures.every((step) => areSameIn(at, picture, step))) return null
  const isReady = isReadyMovement(moves)
  const beatMs = isReady ? BEAT_MS[moves.speed ?? 'usual'] : 1
  return {
    shown: made.steps.map(({ picture: step }) => {
      const place = places[step - 1]
      return place ? { x: place.x + at.x - x, y: place.y + at.y - y, from: place.canvas } : { x: 0, y: 0 }
    }),
    steps: pictureSteps(
      made.steps.map(({ beats }) => ({ duration: beats * beatMs })),
      isReady ? NEIGHBOURS_OF[moves.way] : moves.neighbours,
      cell,
    ),
  }
}

/** The picture out of its tiles: on a sheet with lines between them they do not touch. `null` for one that is too large. */
function wholeOf(tiles: readonly TileOfPicture[]): PixelWords | null {
  const [{ sprite }] = tiles
  const sheet = sprite.image.isLoaded && pixelsOf(sprite.image.image)
  if (!sheet) return null
  const { width, height } = sprite.sourceView
  const [columns, rows] = [
    1 + Math.max(...tiles.map(({ cell }) => cell.x)),
    1 + Math.max(...tiles.map((t) => t.cell.y)),
  ]
  const size = { width: columns * width, height: rows * height }
  if (!isSmallEnough(size)) return null
  const whole = { ...size, words: new Uint32Array(size.width * size.height) }
  const from = { width: sheet.width, height: sheet.data.height, words: sheet.words }
  for (const { sprite: tile, cell } of tiles) {
    layWords(from, whole, cell.x * width, cell.y * height, tile.sourceView)
  }
  return whole
}
