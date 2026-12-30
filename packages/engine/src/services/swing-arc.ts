import { type ExcaliburGraphicsContext, Graphic } from 'excalibur'
import type { Facing } from '../types/data/index.ts'
import { context2d } from './canvas-2d.ts'

/** Pictures of one swing, first to last. The still one, for reduced motion, comes after them. */
export const SWING_STEPS = 3
export const STILL_STEP = SWING_STEPS

/** From where to where each picture reaches, in degrees around the way the hero looks. */
const SPANS: readonly (readonly [number, number])[] = [
  [-65, -5],
  [-65, 40],
  [-20, 65],
  [-65, 65],
]
/** Half the widest part of the streak, in px. */
const HALF_WIDTH = 2.5
/** Light on the dark of a cave, with a dark edge against snow and sand. */
const LIGHT = '#ffffff'
const EDGE = '#1d1a33'

/** Where the middle of a swing points, in degrees; y grows down. */
const TURN: Readonly<Record<Exclude<Facing, 'left'>, number>> = { right: 0, down: 90, up: 270 }

/** One pixel of the streak, from the corner of its picture. */
export interface ArcPixel {
  x: number
  y: number
  edge: boolean
}

/** Half the side of the square picture the streak is drawn in; its middle is the hero's feet. */
export function arcExtent(radius: number): number {
  return Math.ceil(radius + HALF_WIDTH) + 1
}

/** The pixels of one step of a swing, thin at both ends. In whole pixels, like the pictures around it. */
export function arcPixels(facing: Facing, radius: number, step: number): ArcPixel[] {
  const [from, to] = SPANS[step] ?? SPANS[STILL_STEP]
  const extent = arcExtent(radius)
  // To the left is to the right in a mirror, so both come down from above, as the hand does (`handAt`).
  const [side, turn] = facing === 'left' ? [-1, TURN.right] : [1, TURN[facing]]
  const isLight = (x: number, y: number): boolean => {
    const [dx, dy] = [(x + 0.5 - extent) * side, y + 0.5 - extent]
    const angle = ((Math.atan2(dy, dx) * 180) / Math.PI - turn + 540 + 360) % 360
    const along = (angle - 180 - from) / (to - from)
    if (along < 0 || along > 1) return false
    return Math.abs(Math.hypot(dx, dy) - radius) <= HALF_WIDTH * Math.sin(Math.PI * along)
  }
  const pixels: ArcPixel[] = []
  for (let y = 0; y < extent * 2; y++) {
    for (let x = 0; x < extent * 2; x++) {
      if (isLight(x, y)) pixels.push({ x, y, edge: false })
      else if (isLight(x - 1, y) || isLight(x + 1, y) || isLight(x, y - 1) || isLight(x, y + 1)) {
        pixels.push({ x, y, edge: true })
      }
    }
  }
  return pixels
}

/** One step of a swing as a picture, drawn once. */
export class SwingArcGraphic extends Graphic {
  constructor(private readonly canvas: HTMLCanvasElement) {
    super({ width: canvas.width, height: canvas.height })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void {
    ctx.drawImage(this.canvas, x, y)
  }

  clone(): SwingArcGraphic {
    return new SwingArcGraphic(this.canvas)
  }
}

/** `null` where nothing can be drawn (a host without a canvas). */
export function swingArcGraphic(facing: Facing, radius: number, step: number): SwingArcGraphic | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = arcExtent(radius) * 2
  const ctx = context2d(canvas)
  if (!ctx) return null
  for (const { x, y, edge } of arcPixels(facing, radius, step)) {
    ctx.fillStyle = edge ? EDGE : LIGHT
    ctx.fillRect(x, y, 1, 1)
  }
  return new SwingArcGraphic(canvas)
}
