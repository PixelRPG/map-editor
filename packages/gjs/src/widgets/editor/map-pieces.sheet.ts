/** The pixels of a sheet, RGBA in this order in memory, colours multiplied by alpha. */
export interface SheetPixels {
  readonly pixels: Uint32Array
  /** Pixels from one row to the next. */
  readonly stride: number
  readonly width: number
  readonly height: number
}

/** Where a sprite lies in its sheet. */
export interface SpritePlace {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A picture in one of its sizes. `isOpaque`: nothing shines through. */
export interface Raster {
  readonly pixels: Uint32Array
  readonly width: number
  readonly height: number
  readonly isOpaque: boolean
}

/** Pixels along the edge of a tile. A game can come from another device, and the format does not say where to end. */
const MAX_TILE_EDGE = 1024

export const isTileEdge = (length: number): boolean => Number.isInteger(length) && length > 0 && length <= MAX_TILE_EDGE

let lastSheetId = 0

/** The sprites of one sheet, cut out when they are first asked for, and shared by every map drawn with it. */
export class SheetSprites {
  /** Another one for every sheet that was read, also for the same one read anew. */
  readonly id = ++lastSheetId
  private readonly sprites = new Map<number, SheetSprite>()

  constructor(
    private readonly sheet: SheetPixels,
    private readonly places: readonly SpritePlace[],
  ) {}

  /** `null` for a sprite the sheet does not have, or one of an impossible size. */
  get(index: number): SheetSprite | null {
    const known = this.sprites.get(index)
    if (known) return known
    const place = this.places[index]
    if (!place || !isTileEdge(place.width) || !isTileEdge(place.height)) return null
    if (place.x >= this.sheet.width || place.y >= this.sheet.height) return null
    const sprite = new SheetSprite(cut(this.sheet, place))
    this.sprites.set(index, sprite)
    return sprite
  }
}

/** One sprite in its own size, and in halves of it as they are asked for. */
export class SheetSprite {
  /** Of its pixels: the same for a sheet that was read anew, another one after somebody drew on it. */
  readonly stamp: number
  private readonly sizes: Raster[]

  constructor(whole: Raster) {
    this.sizes = [whole]
    this.stamp = whole.pixels.reduce((stamp, pixel) => foldStamp(stamp, pixel), foldStamp(whole.width, whole.height))
  }

  /** Halved `level` times. */
  at(level: number): Raster {
    while (this.sizes.length <= level) this.sizes.push(halve(this.sizes[this.sizes.length - 1]))
    return this.sizes[level]
  }
}

/** Take `value` into a stamp (FNV-1a over whole numbers), in an order that counts. */
export function foldStamp(stamp: number, value: number): number {
  return Math.imul(stamp ^ value, 16777619) >>> 0
}

/** What of `place` lies outside the sheet is see-through. */
function cut(sheet: SheetPixels, { x, y, width, height }: SpritePlace): Raster {
  const pixels = new Uint32Array(width * height)
  let isOpaque = true
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const isInside = x + i < sheet.width && y + j < sheet.height
      const pixel = isInside ? sheet.pixels[(y + j) * sheet.stride + x + i] : 0
      if (pixel >>> 24 !== 255) isOpaque = false
      pixels[j * width + i] = pixel
    }
  }
  return { pixels, width, height, isOpaque }
}

/** Each pixel is the mean of four: nothing gets lost and nothing flickers, as it does when pixels are left out. */
function halve({ pixels, width, height, isOpaque }: Raster): Raster {
  const [halfWidth, halfHeight] = [(width + 1) >> 1, (height + 1) >> 1]
  const out = new Uint32Array(halfWidth * halfHeight)
  for (let y = 0; y < halfHeight; y++) {
    const above = 2 * y * width
    const below = Math.min(2 * y + 1, height - 1) * width
    for (let x = 0; x < halfWidth; x++) {
      const left = 2 * x
      const right = Math.min(left + 1, width - 1)
      out[y * halfWidth + x] = mean(
        pixels[above + left],
        pixels[above + right],
        pixels[below + left],
        pixels[below + right],
      )
    }
  }
  return { pixels: out, width: halfWidth, height: halfHeight, isOpaque }
}

/** Two channels at a time, each with the room of 16 bits. */
function mean(a: number, b: number, c: number, d: number): number {
  const even = (a & 0xff00ff) + (b & 0xff00ff) + (c & 0xff00ff) + (d & 0xff00ff) + 0x020002
  const odd =
    ((a >>> 8) & 0xff00ff) + ((b >>> 8) & 0xff00ff) + ((c >>> 8) & 0xff00ff) + ((d >>> 8) & 0xff00ff) + 0x020002
  return (((even >>> 2) & 0xff00ff) | (((odd >>> 2) & 0xff00ff) << 8)) >>> 0
}
