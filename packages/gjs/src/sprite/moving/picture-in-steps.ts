import type Gdk from '@girs/gdk-4.0'
import { context2d, type MovingSprite, pictureStepAt, pixelsOf, untilNextStep } from '@pixelrpg/engine'

import { textureOf } from '../../widgets/cast/drawing-picture.ts'

/** A picture that moves, as GTK draws it: a small picture for each step, by the steps the map goes by. */
export interface PictureInSteps {
  /** What it shows at `ms`. */
  at(ms: number): Gdk.Texture
  /** In how many ms it shows something else. */
  untilNext(ms: number): number
}

type Steps = NonNullable<ReturnType<MovingSprite['movement']>>
type Step = Steps['shown'][number]

/**
 * The steps of `sprite`, which is in `cell` of its sheet; `null` for one in which nothing moves. They are worked out
 * now, which takes a moment.
 */
export function pictureInSteps(sprite: MovingSprite, cell: { x: number; y: number }): PictureInSteps | null {
  const movement = sprite.movement()
  if (!movement) return null
  const { shown, steps } = movement
  const pictures: (Gdk.Texture | null)[] = []
  for (const step of shown) {
    // Most ways come back to a picture: it is one texture then.
    const before = shown.findIndex((other) => isSameStep(other, step))
    pictures.push(pictures[before] ?? textureOfStep(sprite, step))
  }
  if (!pictures.every((picture) => picture !== null)) return null
  return {
    at: (ms) => pictures[pictureStepAt(steps, ms, cell)],
    untilNext: (ms) => untilNextStep(steps, ms),
  }
}

const isSameStep = (one: Step, other: Step) =>
  one.x === other.x && one.y === other.y && one.from === other.from && !one.isMirrored === !other.isMirrored

function textureOfStep({ sourceView, image }: MovingSprite, { x, y, from, isMirrored }: Step): Gdk.Texture | null {
  const { width, height } = sourceView
  const [left, top] = [sourceView.x + x, sourceView.y + y]
  const words = from ? wordsOn(from as HTMLCanvasElement, left, top, width, height) : null
  const sheet = from ? null : pixelsOf(image.image)
  const source = words ? { words, width, left: 0, top: 0 } : sheet && { ...sheet, left, top }
  if (!source) return null
  const picture = new Uint32Array(width * height)
  for (let row = 0; row < height; row++) {
    const begin = (source.top + row) * source.width + source.left
    const line = source.words.slice(begin, begin + width)
    picture.set(isMirrored ? line.reverse() : line, row * width)
  }
  return textureOf({ data: new Uint8Array(picture.buffer), width, height })
}

/** The canvas of the steps grows with each picture that is worked out, so nobody may keep what was on it. */
function wordsOn(canvas: HTMLCanvasElement, x: number, y: number, width: number, height: number): Uint32Array | null {
  const pixels = context2d(canvas)?.getImageData(x, y, width, height).data
  return pixels ? new Uint32Array(pixels.buffer, pixels.byteOffset, width * height) : null
}
