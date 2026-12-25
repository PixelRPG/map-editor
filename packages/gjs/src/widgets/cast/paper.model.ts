// Taking the paper away around a drawing. GTK-free, unit-tested.

import { colourDistance, PAPER_TOLERANCE, paperOf } from './drawing.model.ts'
import type { SheetPicture } from './sheet-profile.ts'

/** So many pixels a line needs from paper to full ink, at most. */
const SOFT_EDGE = 3
/** A colour this far off the way from paper to ink is a colour of its own, not a mix of the two. */
const OFF_THE_WAY = 60

/**
 * `picture` without its paper, `null` when its edges show none. Only paper
 * that hangs together with the edge goes: the white of an eye stays. A soft
 * edge is a mix of paper and ink; it becomes ink that is as see-through as
 * the mix was light, or a light rim would stay around the drawing.
 */
export function withoutPaper(picture: SheetPicture): SheetPicture | null {
  const paper = paperOf(picture)
  if (paper === null || paper >>> 24 < 16) return null
  const { width, height } = picture
  const colours = coloursOf(picture)
  const isPaper = connectedPaper(colours, width, paper)
  const data = new Uint8Array(colours.slice().buffer)
  for (const at of edgeOf(isPaper, width)) data.set(unmixed(colours, isPaper, at, width, paper), at * 4)
  for (let at = 0; at < isPaper.length; at++) if (isPaper[at]) data.fill(0, at * 4, at * 4 + 4)
  return { data, width, height }
}

/** All pixels in one row of packed colours. A sheet has millions of them, so none is asked for one by one. */
function coloursOf({ data, width, height, stride = width * 4 }: SheetPicture): Int32Array {
  const bytes = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) bytes.set(data.subarray(y * stride, y * stride + width * 4), y * width * 4)
  return new Int32Array(bytes.buffer)
}

/** 1 for every pixel of the paper's colour that is reached from the edge. */
function connectedPaper(colours: Int32Array, width: number, paper: number): Uint8Array {
  const { length } = colours
  const found = new Uint8Array(length)
  const open = new Int32Array(length)
  let count = 0
  const visit = (at: number) => {
    if (found[at] !== 0) return
    if (colours[at] !== paper && colourDistance(colours[at], paper) > PAPER_TOLERANCE) return
    found[at] = 1
    open[count++] = at
  }
  for (let x = 0; x < width; x++) {
    visit(x)
    visit(length - 1 - x)
  }
  for (let y = 0; y < length; y += width) {
    visit(y)
    visit(y + width - 1)
  }
  while (count > 0) {
    const at = open[--count]
    const x = at % width
    if (x > 0) visit(at - 1)
    if (x < width - 1) visit(at + 1)
    if (at >= width) visit(at - width)
    if (at < length - width) visit(at + width)
  }
  return found
}

/** Every place at most `reach` px from `at`, itself left out. */
function* around(at: number, reach: number, width: number, length: number): Generator<number> {
  const [x, y] = [at % width, Math.floor(at / width)]
  const last = length / width - 1
  for (let ny = Math.max(0, y - reach); ny <= Math.min(last, y + reach); ny++) {
    for (let nx = Math.max(0, x - reach); nx <= Math.min(width - 1, x + reach); nx++) {
      if (nx !== x || ny !== y) yield ny * width + nx
    }
  }
}

/** The pixels of the drawing that lie close enough to the paper to be a mix with it. */
function edgeOf(isPaper: Uint8Array, width: number): Set<number> {
  const edge = new Set<number>()
  const { length } = isPaper
  for (let at = 0; at < length; at++) {
    if (isPaper[at] === 0) continue
    // A row's end next to the start of the following one only looks at a few pixels too many.
    if (isPaper[at - 1] !== 0 && isPaper[at + 1] !== 0 && isPaper[at - width] !== 0 && isPaper[at + width] !== 0)
      continue
    for (const near of around(at, SOFT_EDGE - 1, width, length)) if (isPaper[near] === 0) edge.add(near)
  }
  return edge
}

/** The pixel at `at` as the ink behind it, as see-through as there was paper in it. */
function unmixed(colours: Int32Array, isPaper: Uint8Array, at: number, width: number, paper: number): number[] {
  const own = colours[at]
  let ink = own
  let far = colourDistance(own, paper)
  const share = far
  for (const near of around(at, SOFT_EDGE, width, colours.length)) {
    if (isPaper[near]) continue
    const distance = colourDistance(colours[near], paper)
    if (distance <= far) continue
    const mix = mixed(paper, colours[near], share / distance)
    if (colourDistance(mix, own) > OFF_THE_WAY) continue
    ;[ink, far] = [colours[near], distance]
  }
  const alpha = Math.round((255 * share) / far)
  return [ink & 255, (ink >> 8) & 255, (ink >> 16) & 255, Math.min(alpha, own >>> 24)]
}

function mixed(paper: number, ink: number, share: number): number {
  const channel = (shift: number) => Math.round(((paper >> shift) & 255) * (1 - share) + ((ink >> shift) & 255) * share)
  return channel(0) | (channel(8) << 8) | (channel(16) << 16) | (255 << 24)
}
