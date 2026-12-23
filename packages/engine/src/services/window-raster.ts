import { context2d } from './canvas-2d.ts'
import type { SkinPicture } from './skin-picture.ts'
import { type SkinPiece, skinPieceRect } from './skin-sheet.ts'
import type { ResolvedUiSkin } from './ui-skin.ts'

/** Size of a window in UI pixels. */
export interface WindowSize {
  readonly width: number
  readonly height: number
}

type Slicing = Pick<ResolvedUiSkin, 'insets' | 'edges'>

/**
 * The column (or row) of a piece that each UI pixel of a window shows. The
 * corners keep their size; a window with no room for both loses their inner
 * columns, so its outline stays whole.
 */
function sliceAxis(size: number, natural: number, { insets, edges }: Slicing): number[] {
  // An icon has no edges to repeat: at its own size this maps every pixel to itself.
  const corner = Math.min(insets, natural / 2 - 1)
  const near = Math.min(corner, Math.ceil(size / 2))
  const far = Math.min(corner, Math.floor(size / 2))
  const middle = natural - 2 * corner
  const run = size - near - far
  return Array.from({ length: size }, (_, i) => {
    if (i < near) return i
    if (i >= size - far) return natural - size + i
    const along = i - near
    return corner + (edges === 'tile' ? along % middle : Math.floor((along * middle) / run))
  })
}

const whole = (size: number) => Math.max(1, Math.round(size) || 1)

/** The pixels of `piece` as a window of `size`, `k` device pixels per UI pixel. */
export function composeWindow(
  picture: SkinPicture,
  slicing: Slicing,
  piece: SkinPiece,
  size: WindowSize,
  k: number,
): SkinPicture {
  const scale = whole(k)
  const rect = skinPieceRect(piece)
  const columns = sliceAxis(whole(size.width), rect.width, slicing)
  const rows = sliceAxis(whole(size.height), rect.height, slicing)
  const width = columns.length * scale
  const from = new Uint32Array(picture.data.buffer, picture.data.byteOffset, picture.width * picture.height)
  const to = new Uint32Array(width * rows.length * scale)
  rows.forEach((row, y) => {
    const source = (rect.y + row) * picture.width + rect.x
    const start = y * scale * width
    columns.forEach((column, x) => {
      to.fill(from[source + column], start + x * scale, start + (x + 1) * scale)
    })
    for (let copy = 1; copy < scale; copy++) to.copyWithin(start + copy * width, start, start + width)
  })
  return { width, height: rows.length * scale, data: new Uint8ClampedArray(to.buffer) }
}

/** {@link composeWindow} as a canvas; `null` where there is none. */
export function rasterWindow(...window: Parameters<typeof composeWindow>): HTMLCanvasElement | null {
  const { width, height, data } = composeWindow(...window)
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = width
  canvas.height = height
  const ctx = context2d(canvas)
  if (!ctx) return null
  const pixels = ctx.createImageData(width, height)
  pixels.data.set(data)
  ctx.putImageData(pixels, 0, 0)
  return canvas
}
