/** Reads the pictures of the canvas that `Control.Screenshot` answers with. */
import { inflateSync } from 'node:zlib'

/** The pixels of an 8-bit RGB(A) PNG without interlacing, row by row, one number for each. */
export function pictureOf(png) {
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const bpp = png[25] === 6 ? 4 : 3
  const idat = []
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') {
      idat.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))
    }
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * bpp
  const pixels = new Uint32Array(width * height)
  let above = Buffer.alloc(stride)
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1)
    const filter = raw[start]
    const row = raw.subarray(start + 1, start + 1 + stride)
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? row[i - bpp] : 0
      const b = above[i]
      const c = i >= bpp ? above[i - bpp] : 0
      if (filter === 1) row[i] += a
      else if (filter === 2) row[i] += b
      else if (filter === 3) row[i] += (a + b) >> 1
      else if (filter === 4) {
        const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)]
        row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
    }
    for (let x = 0; x < width; x++) pixels[y * width + x] = row.readUIntBE(x * bpp, 3)
    above = row
  }
  return { width, height, pixels }
}

/** Each colour of a picture, with how many pixels have it. */
export function coloursOf({ pixels }) {
  const colours = new Map()
  for (const colour of pixels) colours.set(colour, (colours.get(colour) ?? 0) + 1)
  return colours
}

const ROUNDED = [-1, 0, 1]

/**
 * How much of `a` is not in the same place on `b`, from 0 to 1. The middle of both is laid on one another, for a
 * canvas that got wider or lower keeps its middle; what only one of them has is left out. That middle may lie
 * between two pixels, so one pixel to a side is the same place.
 */
export function shareOfOther(a, b) {
  return Math.min(...ROUNDED.flatMap((x) => ROUNDED.map((y) => shareAt(a, b, x, y))))
}

function shareAt(a, b, byX, byY) {
  const [width, height] = [Math.min(a.width, b.width) - 2, Math.min(a.height, b.height) - 2]
  const inA = ((a.height - height) >> 1) * a.width + ((a.width - width) >> 1)
  const inB = (((b.height - height) >> 1) + byY) * b.width + ((b.width - width) >> 1) + byX
  let other = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (a.pixels[inA + y * a.width + x] !== b.pixels[inB + y * b.width + x]) other++
    }
  }
  return other / (width * height)
}
