import { type Actor, Animation, Color, type ExcaliburGraphicsContext, Graphic, Sprite, vec } from 'excalibur'
import type { Facing } from '../types/data/index.ts'
import { pointsOf, standing } from './figure-points.ts'
import { inkIn, inkOf } from './picture-ink.ts'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import type { UiRect } from './ui-anchor.ts'

/**
 * Two small hands at what is carried over a head. No sheet needs a picture with raised arms for
 * it: the colour is that of its face. Without them a stone as wide as the head looks like a hat.
 */

interface HandColours {
  readonly skin: Color
  readonly edge: Color
}

/** Skin and outline have to differ by so much, all three colours added up, or it is no hand. */
const LEAST_CONTRAST = 90
/** The outline of a figure is this thick at most, in px of its sheet. */
const EDGE_PX = 2
/** A face ends so far down a figure. */
const FACE_ENDS = 0.8

const known = new WeakMap<Graphic, HandColours | null>()

/**
 * What `actor` holds something up with, `picture` over its head; `null` for a figure whose hands nobody
 * can tell. Over a hat it is `hatPx` further up, and one sees the arms beside the hat.
 */
export function raisedHands(actor: Actor, facing: Facing, picture: Graphic, hatPx = 0): Graphic | null {
  const front = standing(actor, 'down') ?? actor.graphics.current
  const { current, localBounds } = actor.graphics
  if (!front || !current) return null
  let colours = known.get(front)
  if (colours === undefined) {
    colours = coloursOf(front)
    known.set(front, colours)
  }
  if (!colours) return null
  const px = Math.max(1, Math.round(localBounds.height / 24))
  const arm = (inkOf(current).width * localBounds.width) / 2
  const { left, right } = lowerSides(picture, HELD_ROWS * px)
  const spots = [Math.round(Math.max(left, -arm)), Math.round(Math.min(right, arm))]
  // From the side the other hand is behind the thing.
  if (facing === 'left') spots.pop()
  if (facing === 'right') spots.shift()
  return new RaisedHandsGraphic(colours, spots, px, Math.round(hatPx))
}

/** How far `picture` goes to both sides of its middle in its lowest `rows`, where one holds it. */
function lowerSides(picture: Graphic, rows: number): { left: number; right: number } {
  const all = inkOf(picture)
  const shown = picture instanceof Animation ? picture.frames[0]?.graphic : picture
  const pixels = shown instanceof Sprite && shown.image.isLoaded ? pixelsOf(shown.image.image) : null
  let { x, width } = all
  if (pixels && shown instanceof Sprite) {
    const { sourceView } = shown
    const height = Math.min(1, rows / picture.height) * sourceView.height
    const bottom = (all.y + all.height) * sourceView.height
    const low = inkIn(pixels, { ...sourceView, y: sourceView.y + Math.max(0, Math.round(bottom - height)), height })
    if (low.width > 0) ({ x, width } = low)
  }
  return { left: (x - 0.5) * picture.width, right: (x + width - 0.5) * picture.width }
}

function coloursOf(front: Graphic): HandColours | null {
  const shown = front instanceof Animation ? front.frames[0]?.graphic : front
  if (!(shown instanceof Sprite) || !shown.image.isLoaded) return null
  const pixels = pixelsOf(shown.image.image)
  if (!pixels) return null
  const { x, y, width, height } = shown.sourceView
  const area = { x, y, width, height }
  return aroundEyes(pixels, area) ?? atHand(pixels, area)
}

/**
 * The skin is what is on both sides of an eye. A hand itself is two pixels, and whatever is
 * near it a sleeve, a stick or a flute: read there, half of our figures have hands in the colour of their clothes.
 */
function aroundEyes({ words, width }: SheetPixels, area: UiRect): HandColours | null {
  const found = new Map<number, { times: number; eye: number }>()
  const widest = Math.max(1, Math.floor(area.width / 8))
  for (let y = area.y; y < area.y + area.height * FACE_ENDS; y++) {
    const row = y * width + area.x
    for (let x = 1; x < area.width - 1; x++) {
      const skin = words[row + x - 1]
      const eye = words[row + x]
      if (!isSkinBeside(skin, eye)) continue
      let end = x + 1
      while (end < x + widest && end < area.width - 1 && words[row + end] === eye) end++
      if (words[row + end] !== skin) continue
      const before = found.get(skin)
      // A mouth may be red.
      const darker = before && light(before.eye) <= light(eye) ? before.eye : eye
      found.set(skin, { times: (before?.times ?? 0) + 1, eye: darker })
    }
  }
  const [skin, seen] = [...found].reduce(
    (most, one) => (one[1].times > most[1].times ? one : most),
    [0, { times: 1, eye: 0 }],
  )
  return seen.times > 1 ? { skin: colourOf(skin), edge: colourOf(seen.eye) } : null
}

/** For a figure without eyes one can find: the first colour inside the outline of its arm. */
function atHand(pixels: SheetPixels, area: UiRect): HandColours | null {
  const hand = pointsOf(pixels, area, 'down')?.hand
  if (!hand) return null
  const at = (inward: number) => pixels.words[(area.y + Math.floor(hand.y)) * pixels.width + area.x + hand.x + inward]
  const edge = at(0)
  for (let inward = 1; inward <= EDGE_PX; inward++) {
    if (isSkinBeside(at(inward), edge)) return { skin: colourOf(at(inward)), edge: colourOf(edge) }
  }
  return null
}

const isSkinBeside = (skin: number, dark: number): boolean =>
  skin >>> 24 > 128 && dark >>> 24 > 128 && light(skin) - light(dark) >= LEAST_CONTRAST
const light = (word: number): number => (word & 255) + ((word >> 8) & 255) + ((word >> 16) & 255)
const colourOf = (word: number): Color => new Color(word & 255, (word >> 8) & 255, (word >> 16) & 255)

/** So much of a thing, from below, is between the hands. */
const HELD_ROWS = 2
/** Three px wide and four high, the outline with them. */
const [WIDTH, HEIGHT] = [3, 4]

class RaisedHandsGraphic extends Graphic {
  constructor(
    private readonly colours: HandColours,
    private readonly spots: readonly number[],
    private readonly px: number,
    private readonly armPx: number,
  ) {
    super({ width: 2 * (Math.max(...spots.map(Math.abs)) + WIDTH * px), height: 2 * (HEIGHT * px + armPx) })
  }

  public clone(): Graphic {
    return new RaisedHandsGraphic(this.colours, this.spots, this.px, this.armPx)
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { px, armPx, colours } = this
    for (const spot of this.spots) {
      const left = x + this.width / 2 + spot - Math.floor((WIDTH * px) / 2)
      const top = y + this.height / 2 - 2 * px - armPx
      ctx.drawRectangle(vec(left, top), WIDTH * px, HEIGHT * px + armPx, colours.edge)
      ctx.drawRectangle(vec(left + px, top + px), (WIDTH - 2) * px, (HEIGHT - 2) * px + armPx, colours.skin)
    }
  }
}
