/** How far apart two colours look, also to somebody who sees no red, no green or no blue. */

type Triple = readonly [number, number, number]
/** What each kind of eye makes of linear light (Machado, Oliveira and Fernandes 2009, nothing of the one cone left). */
export const EYES: Readonly<Record<string, readonly Triple[]>> = {
  'all colours': [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  'no red': [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  'no green': [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  'no blue': [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
}
const times = (rows: readonly Triple[], by: Triple): Triple =>
  rows.map((row) => row.reduce((sum, part, i) => sum + part * by[i], 0)) as unknown as Triple

function light(hex: string): Triple {
  return [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as unknown as Triple
}

/** OKLab, where the same distance looks about as far everywhere. */
function look(hex: string, eye: readonly Triple[]): Triple {
  const seen = times(eye, light(hex)).map((part) => Math.min(1, Math.max(0, part))) as unknown as Triple
  const cones = times(
    [
      [0.4122214708, 0.5363325363, 0.0514459945],
      [0.2119034982, 0.6806995451, 0.1073969566],
      [0.0883024619, 0.2817188376, 0.6299787005],
    ],
    seen,
  ).map(Math.cbrt) as unknown as Triple
  return times(
    [
      [0.2104542553, 0.793617785, -0.0040720468],
      [1.9779984951, -2.428592205, 0.4505937099],
      [0.0259040371, 0.7827717662, -0.808675766],
    ],
    cones,
  )
}
/** 100 is from black to white. */
export const apart = (a: string, b: string, eye: readonly Triple[]) => {
  const [one, other] = [look(a, eye), look(b, eye)]
  return 100 * Math.hypot(...one.map((part, i) => part - other[i]))
}
