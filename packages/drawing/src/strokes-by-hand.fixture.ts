import type { HandPoint } from './shape-meant.ts'
import { Shape } from './shapes.ts'

type Way = ReadonlyArray<readonly [x: number, y: number]>

/** A stroke as a hand draws it, in pixels of the screen, and what it is to become: `null` for what stays as it is. */
export interface StrokeByHand {
  readonly name: string
  readonly meant: Shape.Line | Shape.Box | Shape.Circle | null
  readonly way: Way
}

/** Part of an oval, in degrees: 0 is on the right, 90 below. */
function arc(x: number, y: number, a: number, b: number, from: number, to: number): Way {
  const steps = Math.ceil(Math.abs(to - from) / 10)
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180
    return [x + a * Math.cos(angle), y + b * Math.sin(angle)] as const
  })
}

const SPIRAL: Way = Array.from({ length: 90 }, (_, i) => {
  const [away, angle] = [15 + i, (i * 12 * Math.PI) / 180]
  return [150 + away * Math.cos(angle), 150 + away * Math.sin(angle)] as const
})
const WAVE: Way = Array.from({ length: 50 }, (_, i) => [20 + 5 * i, 100 + 13 * Math.sin(i / 4)] as const)
const PATCH: Way = Array.from({ length: 24 }, (_, i) => [i % 2 === 0 ? 40 : 160, 40 + 5 * i] as const)
const CLOUD: Way = [
  ...arc(70, 120, 35, 30, 90, 270),
  ...arc(120, 85, 40, 35, 190, 350),
  ...arc(180, 115, 40, 35, 270, 450),
  [70, 150],
]

const meant = (shape: StrokeByHand['meant'], all: Readonly<Record<string, Way>>): StrokeByHand[] =>
  Object.entries(all).map(([name, way]) => ({ name, meant: shape, way }))

/** What people draw in a picture, the good ones and those that must be left alone. {@link byHand} makes them tremble. */
export const STROKES: readonly StrokeByHand[] = [
  ...meant(Shape.Line, {
    'a line across': [
      [20, 100],
      [150, 102],
      [280, 99],
    ],
    'a line down, a little aslant': [
      [100, 20],
      [104, 150],
      [107, 290],
    ],
    'a line to the upper right': [
      [30, 260],
      [140, 150],
      [250, 35],
    ],
    'a line in one go, hardly bent': [
      [20, 40],
      [140, 92],
      [270, 160],
    ],
    'a line to the left': [
      [280, 60],
      [150, 110],
      [30, 170],
    ],
    'a line that is not long': [
      [60, 60],
      [90, 82],
      [125, 108],
    ],
    'a line up': [
      [150, 280],
      [147, 160],
      [151, 40],
    ],
  }),
  ...meant(Shape.Box, {
    'a box': [
      [40, 40],
      [220, 44],
      [217, 180],
      [42, 177],
      [41, 43],
    ],
    'a box from below, the other way': [
      [50, 200],
      [52, 60],
      [180, 58],
      [183, 203],
      [55, 199],
    ],
    'a box that is not quite closed': [
      [40, 40],
      [200, 38],
      [203, 200],
      [38, 197],
      [41, 66],
    ],
    'a box whose end goes too far': [
      [60, 50],
      [230, 53],
      [228, 150],
      [58, 148],
      [61, 34],
    ],
    'a box that begins in the middle of a side': [
      [130, 40],
      [230, 42],
      [228, 200],
      [42, 198],
      [40, 41],
      [135, 43],
    ],
    'a small box': [
      [40, 40],
      [100, 41],
      [99, 98],
      [41, 97],
      [40, 42],
    ],
    'a wide box': [
      [20, 80],
      [280, 84],
      [278, 160],
      [22, 157],
      [21, 82],
    ],
  }),
  ...meant(Shape.Circle, {
    'a circle': arc(150, 150, 100, 97, -90, 268),
    'a circle the other way': arc(150, 150, 90, 95, 200, -155),
    'a circle that is not quite closed': arc(140, 140, 80, 84, -60, 275),
    'a circle whose end goes too far': arc(140, 140, 90, 86, -90, 292),
    'a small circle': arc(80, 80, 34, 32, -90, 265),
    'a wide oval': arc(150, 120, 130, 75, 180, 535),
    'a high oval': arc(120, 150, 60, 110, -100, 255),
  }),
  ...meant(null, {
    'a dot': [
      [100, 100],
      [103, 102],
    ],
    'a short stroke': [
      [100, 100],
      [118, 109],
      [136, 117],
    ],
    'an eye of a few dots': [
      [100, 100],
      [122, 101],
      [121, 121],
      [101, 120],
      [100, 102],
    ],
    'a zigzag': [
      [20, 100],
      [70, 50],
      [120, 100],
      [170, 50],
      [220, 100],
      [270, 50],
    ],
    'a low zigzag': [
      [20, 100],
      [60, 80],
      [100, 101],
      [140, 81],
      [180, 100],
      [220, 80],
    ],
    'a wave': WAVE,
    'a filled patch': PATCH,
    'a spiral': SPIRAL,
    'an S': [...arc(150, 80, 50, 40, -30, -270), ...arc(150, 160, 50, 40, -90, 150)],
    'a U': [[60, 40], [60, 140], ...arc(110, 140, 50, 50, 180, 0), [160, 40]],
    'a C': arc(150, 150, 80, 90, -45, -315),
    'an L': [
      [60, 40],
      [62, 200],
      [170, 202],
    ],
    'a V': [
      [50, 50],
      [110, 200],
      [170, 52],
    ],
    'a D': [[60, 40], [60, 220], ...arc(62, 130, 110, 90, 90, -90)],
    'an 8': [...arc(140, 80, 45, 40, 90, 450), ...arc(140, 170, 55, 50, 270, -90)],
    'a 6': [[190, 40], [120, 90], ...arc(140, 170, 50, 48, 200, -160)],
    'a brow': arc(150, 200, 130, 60, 200, 340),
    'a triangle': [
      [130, 40],
      [220, 200],
      [40, 198],
      [128, 42],
    ],
    'a tip on its end': [
      [140, 30],
      [240, 140],
      [142, 250],
      [40, 142],
      [138, 32],
    ],
    'a house': [
      [60, 120],
      [140, 40],
      [220, 120],
      [218, 230],
      [62, 228],
      [60, 122],
    ],
    'a roof': [
      [40, 160],
      [90, 80],
      [210, 82],
      [260, 160],
      [42, 161],
    ],
    'a heart': [[140, 90], ...arc(100, 80, 42, 38, 0, -190), [140, 210], ...arc(182, 80, 42, 38, 10, -180)],
    'a drop': [[140, 30], ...arc(140, 170, 65, 60, -30, 210), [140, 32]],
    'a leaf': [
      [40, 150],
      [100, 90],
      [180, 80],
      [250, 140],
      [190, 200],
      [100, 205],
      [42, 152],
    ],
    'a cloud': CLOUD,
    'a star': [
      [140, 30],
      [200, 210],
      [45, 95],
      [235, 95],
      [80, 212],
      [138, 32],
    ],
    'a line there and back': [
      [40, 100],
      [240, 104],
      [60, 108],
    ],
    'a line with a hook': [
      [40, 100],
      [220, 103],
      [226, 140],
    ],
    'a line that bends at its end': [
      [40, 60],
      [160, 62],
      [235, 110],
    ],
    'half a circle, closed': [[50, 150], ...arc(150, 150, 100, 90, 180, 360), [52, 151]],
  }),
]

/**
 * As a finger would leave it: a point every few pixels, the corners a little round, and a slow tremble of some
 * pixels. Each `hand` trembles in its own way, and always the same.
 */
export function byHand(way: Way, hand: number, tremble = 2.5): HandPoint[] {
  const dense = way.slice(1).flatMap(([x, y], i) => {
    const [fromX, fromY] = way[i]
    const steps = Math.max(1, Math.round(Math.hypot(x - fromX, y - fromY) / 5))
    return Array.from({ length: steps }, (_, at) => ({
      x: fromX + ((x - fromX) * at) / steps,
      y: fromY + ((y - fromY) * at) / steps,
    }))
  })
  const all = [...dense, { x: way[way.length - 1][0], y: way[way.length - 1][1] }]
  return all.map((_, i) => {
    const near = all.slice(Math.max(0, i - 1), i + 2)
    const middle = (of: (point: HandPoint) => number) => near.reduce((sum, point) => sum + of(point), 0) / near.length
    return {
      x: middle(({ x }) => x) + tremble * Math.sin(i / (3.1 + hand) + 2 * hand),
      y: middle(({ y }) => y) + tremble * Math.sin(i / (4.3 + hand) + 5 * hand + 1),
    }
  })
}
