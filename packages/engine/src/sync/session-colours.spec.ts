import { describe, expect, it } from '@gjsify/unit'

import { DEFAULT_ASSISTANT_INFO } from '../services/assistant-presence.ts'
import { PEER_COLOURS } from './session-colours.ts'

type Three = readonly [number, number, number]
type Matrix = readonly [Three, Three, Three]

const times = (matrix: Matrix, [a, b, c]: Three): Three =>
  matrix.map(([x, y, z]) => x * a + y * b + z * c) as unknown as Three

/** How linear light looks to everybody, and to somebody without the red or the green cones (Machado and others, 2009). */
const EYES: Readonly<Record<string, Matrix>> = {
  all: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  noRed: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  noGreen: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
}

function light(hex: string): Three {
  return [1, 3, 5].map((at) => {
    const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }) as unknown as Three
}

/** Oklab, where equal distances look alike. */
function seen(colour: string, eyes: Matrix): Three {
  const shown = times(eyes, light(colour)).map((part) => Math.min(1, Math.max(0, part))) as unknown as Three
  const cones = times(
    [
      [0.4122214708, 0.5363325363, 0.0514459929],
      [0.2119034982, 0.6806995451, 0.1073969566],
      [0.0883024619, 0.2817188376, 0.6299787005],
    ],
    shown,
  ).map(Math.cbrt) as unknown as Three
  return times(
    [
      [0.2104542553, 0.793617785, -0.0040720468],
      [1.9779984951, -2.428592205, 0.4505937099],
      [0.0259040371, 0.7827717662, -0.808675766],
    ],
    cones,
  )
}

/** How far apart two colours are for whoever cannot tell them apart best. */
function distance(one: string, other: string): number {
  const each = Object.values(EYES).map((eyes) => {
    const [a, b] = [seen(one, eyes), seen(other, eyes)]
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  })
  return Math.min(...each)
}

export default async () => {
  await describe('the colours of people', async () => {
    await it('are far from the assistant, also for whoever sees red and green alike', async () => {
      const near = PEER_COLOURS.filter((colour) => distance(colour, DEFAULT_ASSISTANT_INFO.color) < 0.15)
      expect(near).toStrictEqual([])
    })

    await it('are no two of a kind', async () => {
      const pairs = PEER_COLOURS.flatMap((one, i) => PEER_COLOURS.slice(i + 1).map((other) => [one, other] as const))
      const near = pairs.filter(([one, other]) => distance(one, other) < 0.05)
      expect(near).toStrictEqual([])
    })
  })
}
