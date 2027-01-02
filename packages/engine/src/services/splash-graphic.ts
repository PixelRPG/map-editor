import { Animation, Color, type ExcaliburGraphicsContext, Graphic, Sprite, vec } from 'excalibur'
import type { FootPoint } from './actor-tile.ts'
import { inkOf } from './picture-ink.ts'

/** So long one sees a splash. */
export const SPLASH_MS = 820
/** So far to each side it draws, in px: also what swims back to the shore. */
const REACH = 56

const RING = Color.fromHex('#e8f8ff')
/** When each ring begins, how long it is seen, and how wide it grows from where. */
const RINGS_FROM = [0, 200] as const
const RING_MS = 620
const [NARROW, WIDE] = [4, 13]
/** Seen from above at a slant. */
const FLAT = 0.45
/** For somebody who wants no motion there is one, as wide as this, that only fades. */
const STILL_RING = 9

const DROPS_MS = 380
/** To which side each drop goes, and how high. */
const DROPS = [
  [-9, 7],
  [-6, 12],
  [-2, 9],
  [3, 13],
  [6, 9],
  [9, 6],
] as const

/** What falls in goes under this far at first, comes up a little, and stays there while it swims. */
const PLUNGES_MS = 110
const RISES_MS = 260
const PLUNGED = 0.65
export const SWIMS = 0.45
/** After this nothing is left of what goes under. */
const GONE_MS = 680
/** For somebody who wants no motion it is half under and then gone. */
const STILL_GONE_MS = 380

/** Which part of something is under water so long after it fell in. */
export function partUnder(ageMs: number, swims: boolean, isStill: boolean): number {
  if (isStill) return swims || ageMs < STILL_GONE_MS ? SWIMS : 1
  if (ageMs < PLUNGES_MS) return PLUNGED * (ageMs / PLUNGES_MS)
  if (ageMs < RISES_MS) return PLUNGED + (SWIMS - PLUNGED) * ((ageMs - PLUNGES_MS) / (RISES_MS - PLUNGES_MS))
  if (swims) return SWIMS
  return Math.min(1, SWIMS + (1 - SWIMS) * ((ageMs - RISES_MS) / (GONE_MS - RISES_MS)))
}

/** What falls into water, as it is drawn: without the empty room around it. */
export interface Swimmer {
  readonly width: number
  readonly height: number
  /** Without its lowest `cutPx`, which are under water. */
  readonly above: (cutPx: number) => Graphic | null
}

/** `null` where it is no picture of a sheet. */
export function swimmerOf(picture: Graphic): Swimmer | null {
  const shown = picture instanceof Animation ? picture.currentFrame?.graphic : picture
  if (!(shown instanceof Sprite)) return null
  const { x, y, width, height } = shown.sourceView
  const ink = inkOf(shown)
  const area = {
    x: x + Math.round((shown.flipHorizontal ? 1 - ink.x - ink.width : ink.x) * width),
    y: y + Math.round(ink.y * height),
    width: Math.round(ink.width * width),
    height: Math.round(ink.height * height),
  }
  const cut = new Map<number, Sprite>()
  return {
    width: area.width,
    height: area.height,
    above(cutPx) {
      const left = area.height - cutPx
      if (left <= 0 || area.width <= 0) return null
      const known = cut.get(cutPx)
      if (known) return known
      const size = { width: area.width, height: left }
      const sprite = new Sprite({ image: shown.image, sourceView: { ...area, ...size }, destSize: size })
      sprite.flipHorizontal = shown.flipHorizontal
      cut.set(cutPx, sprite)
      return sprite
    },
  }
}

/** A splash, from the point where something fell in. */
export interface SplashLook {
  readonly swimmer: Swimmer | null
  /** It does not go under. */
  readonly swims: boolean
  readonly isStill: boolean
  /** Whether there is water so far from that point: a ring ends at the shore. */
  readonly isWater: (x: number, y: number) => boolean
}

/**
 * Drops, two rings that grow, and what fell in, which ends at the line of the water. Turn
 * {@link ageMs}; {@link swum} is how far it has gone since. The middle of the picture is where it fell in.
 */
export class SplashGraphic extends Graphic {
  ageMs = 0
  /** `null` = it is not in the water any more. */
  swum: FootPoint | null = { x: 0, y: 0 }

  constructor(private readonly look: SplashLook) {
    super({ width: 2 * REACH, height: 2 * REACH })
  }

  public clone(): SplashGraphic {
    return new SplashGraphic(this.look)
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, left: number, top: number): void {
    const [x, y] = [left + REACH, top + REACH]
    for (const { run, opacity } of this.rings()) {
      const [from, row, width] = run
      ctx.drawRectangle(vec(x + from, y + row), width, 1, withOpacity(RING, opacity * this.opacity))
    }
    this.drawSwimmer(ctx, x, y)
    if (this.look.isStill) return
    for (const [dropX, dropY] of this.drops()) ctx.drawRectangle(vec(x + dropX, y + dropY), 1, 1, RING)
  }

  /** What is drawn of the rings now, in rows of px that are all on water. */
  rings(): { readonly run: PixelRun; readonly opacity: number }[] {
    const { isStill, isWater } = this.look
    if (isStill) {
      const opacity = 1 - this.ageMs / SPLASH_MS
      return opacity > 0 ? runsOf(STILL_RING, isWater).map((run) => ({ run, opacity })) : []
    }
    return RINGS_FROM.flatMap((from) => {
      const done = (this.ageMs - from) / RING_MS
      if (done < 0 || done >= 1) return []
      const radius = Math.round(NARROW + (WIDE - NARROW) * (1 - (1 - done) ** 2))
      return runsOf(radius, isWater).map((run) => ({ run, opacity: 1 - done }))
    })
  }

  private drops(): (readonly [number, number])[] {
    const done = this.ageMs / DROPS_MS
    if (done >= 1) return []
    return DROPS.filter(([x]) => this.look.isWater(x, 0)).map(([x, high]) => [
      Math.round(x * (0.3 + 0.7 * done)),
      -Math.round(Math.sin(Math.PI * done) * high),
    ])
  }

  private drawSwimmer(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    const { swimmer, swims, isStill } = this.look
    if (!swimmer || !this.swum) return
    const under = Math.round(partUnder(this.ageMs, swims, isStill) * swimmer.height)
    const above = swimmer.above(under)
    if (!above) return
    const left = x + Math.round(this.swum.x - swimmer.width / 2)
    const line = y + Math.round(this.swum.y)
    above.draw(ctx, left, line - above.height)
    // The water closes around it.
    if (under > 0) ctx.drawRectangle(vec(left - 1, line), swimmer.width + 2, 1, withOpacity(RING, 0.8))
  }
}

/** So many px in a row, from the middle of a ring. */
export type PixelRun = readonly [x: number, y: number, width: number]

/** The px of a ring that are on water. */
function runsOf(radius: number, isWater: SplashLook['isWater']): PixelRun[] {
  const flat = Math.max(1, Math.round(radius * FLAT))
  const inside = (x: number, y: number) => (x / (radius + 0.5)) ** 2 + (y / (flat + 0.5)) ** 2 <= 1
  const runs: PixelRun[] = []
  for (let y = -flat; y <= flat; y++) {
    let from: number | null = null
    for (let x = -radius; x <= radius + 1; x++) {
      const isEdge = inside(x, y) && !(inside(x - 1, y) && inside(x + 1, y) && inside(x, y - 1) && inside(x, y + 1))
      if (isEdge && isWater(x, y)) from ??= x
      else if (from !== null) {
        runs.push([from, y, x - from])
        from = null
      }
    }
  }
  return runs
}

function withOpacity(colour: Color, opacity: number): Color {
  return new Color(colour.r, colour.g, colour.b, Math.max(0, Math.min(1, opacity)))
}
