import { rgbaOf } from './colour.ts'
import { cutInTwo, pixelAt } from './cut-in-two.ts'
import { colourAt, type Picture } from './picture.ts'

/** One step of a picture that moves, and how long it stays. */
export interface StepShown {
  readonly picture: Picture
  readonly ms: number
}

/** More flashes in a second than these can harm who looks at them. */
const MOST_FLASHES = 3
/** So much lighter or darker, of 255, is a part of a flash. */
const FLASH = 40
/** A spark may blink. This share of what is drawn is more than a spark. */
const LARGE_SHARE = 1 / 4
/** What is behind a clear pixel: the lightness of grass. */
const BEHIND = 145

/** What may be wrong with steps that come one after the other and then again from the first one, which is the picture itself. */
export function stepRemarks(steps: readonly StepShown[]): string[] {
  const flashes = flashesIn(steps)
  const jump = steps.flatMap(({ picture }, i) => {
    const before = (i + steps.length - 1) % steps.length
    const moved = steps.length > 1 ? movedAsAWhole(steps[before].picture, picture) : null
    return moved ? [`step ${i} is the whole of step ${before} moved ${moved}, so all of it jumps.`] : []
  })
  const cut = cutIn(steps.map(({ picture }) => picture))
  const foot = footOf(steps[0].picture)
  // On another row it goes up or down, as what floats does.
  const sliding = steps.findIndex(({ picture }) => {
    const { row, columns } = footOf(picture)
    return row === foot.row && columns !== foot.columns
  })
  return [
    ...(flashes > MOST_FLASHES
      ? [
          `it flashes ${Math.round(flashes)} times a second, which is unpleasant and can harm; take 200 ms or more for each step.`,
        ]
      : []),
    ...(cut ? [cut] : []),
    ...(jump.length > 0
      ? jump.slice(-1)
      : sliding > 0
        ? [`step ${sliding} stands on other pixels than the picture, so it slides on its foot.`]
        : []),
  ]
}

/** The first step in which it falls apart, seen from the one before it or from the picture itself. */
function cutIn(pictures: readonly Picture[]): string | null {
  for (const [i, picture] of pictures.entries()) {
    const cut = i > 0 && (cutInTwo(pictures[0], picture) ?? cutInTwo(pictures[i - 1], picture))
    if (cut)
      return `step ${i} is cut in two ${cut}, and the rest did not. Move it as a whole, or bend it where it is thin.`
  }
  return null
}

/** How often in its fastest second a large part of it gets much lighter and darker again. */
export function flashesIn(steps: readonly StepShown[]): number {
  const [{ picture }] = steps
  const loop = steps.reduce((sum, { ms }) => sum + ms, 0)
  // Once to know where it comes from, and then a second more than all of it.
  const times = loop > 0 ? 1 + Math.ceil((loop + 1000) / loop) : 0
  const pixels = Array.from({ length: picture.width * picture.height }, (_, at) => {
    const colours = steps.map((step) => colourAt(step.picture, at % picture.width, Math.floor(at / picture.width)))
    return colours.some((colour) => colour !== null) ? [colours.map(lightness).join()] : []
  }).flat()
  // One for each pixel, the fastest first: as often as the last of a large part of them, all of it flashes.
  const rates = [...Map.groupBy(pixels, (series) => series)]
    .flatMap(([series, { length }]) => Array<number>(length).fill(fastest(series.split(',').map(Number), steps, times)))
    .sort((one, other) => other - one)
  return rates[Math.ceil(rates.length * LARGE_SHARE) - 1] ?? 0
}

function lightness(colour: string | null): number {
  if (colour === null) return BEHIND
  const [red, green, blue, alpha] = rgbaOf(colour)
  const own = 0.299 * red + 0.587 * green + 0.114 * blue
  return Math.round(BEHIND + ((own - BEHIND) * alpha) / 255)
}

/** Flashes in the fastest second of one pixel: a flash is up and down again. */
function fastest(series: readonly number[], steps: readonly StepShown[], times: number): number {
  const turns: number[] = []
  let [extreme, direction, now] = [series[0], 0, 0]
  for (let i = 0; i < times * series.length; i++) {
    const value = series[i % series.length]
    const way = Math.sign(value - extreme)
    if (way === direction) extreme = value
    else if (Math.abs(value - extreme) >= FLASH) {
      turns.push(now)
      ;[extreme, direction] = [value, way]
    }
    now += steps[i % steps.length].ms
  }
  return Math.max(0, ...turns.map((from) => turns.filter((at) => at >= from && at < from + 1000).length)) / 2
}

/** So far something is looked for; who walks off farther is another picture. */
const FARTHEST = 4
const SHIFTS = Array.from({ length: (2 * FARTHEST + 1) ** 2 }, (_, i) => ({
  right: (i % (2 * FARTHEST + 1)) - FARTHEST,
  down: Math.floor(i / (2 * FARTHEST + 1)) - FARTHEST,
})).filter(({ right, down }) => Math.max(Math.abs(right), Math.abs(down)) > 1)

/** `2 up`, where `next` is nothing but `one` somewhere else. A pixel aside is no jump: what floats goes up and down by one. */
function movedAsAWhole(one: Picture, next: Picture): string | null {
  const { width, height } = one
  const places = Array.from({ length: width * height }, (_, i) => [i % width, Math.floor(i / width)] as const)
  const isMoved = ({ right, down }: { right: number; down: number }) =>
    places.every(([x, y]) => pixelAt(next, x, y) === pixelAt(one, x - right, y - down))
  if (places.every(([x, y]) => pixelAt(next, x, y) === pixelAt(one, x, y))) return null
  const shift = SHIFTS.find(isMoved)
  if (!shift) return null
  const { right, down } = shift
  return [
    ...(down ? [`${Math.abs(down)} ${down < 0 ? 'up' : 'down'}`] : []),
    ...(right ? [`${Math.abs(right)} ${right < 0 ? 'left' : 'right'}`] : []),
  ].join(' and ')
}

/** Where it touches the ground: the pixels of its lowest row. */
function footOf(picture: Picture): { readonly row: number; readonly columns: string } {
  const columnsIn = (row: number) =>
    Array.from({ length: picture.width }, (_, x) => x).filter((x) => colourAt(picture, x, row) !== null)
  const row = Array.from({ length: picture.height }, (_, y) => y).findLast((y) => columnsIn(y).length > 0) ?? -1
  return { row, columns: columnsIn(row).join() }
}
