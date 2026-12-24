import { ImageSource } from 'excalibur'
import { toFetchUrl } from '../utils/file.ts'
import { pixelsOf } from './sheet-pixels.ts'
import type { SkinArt } from './skin-art.ts'
import { SKIN_PIECE_SIZE, SKIN_SHEET_SIZE, type SkinPiece, skinPieceRect } from './skin-sheet.ts'
import { builtInSkinArt, type ResolvedUiSkin } from './ui-skin.ts'

/** The pixels of a skin sheet, RGBA. */
export interface SkinPicture {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
}

type Rgb = readonly [number, number, number]

function rgbOf(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255]
}

/** Paint a built-in skin's sheet. Needs no canvas and no file, so there is nothing to wait for. */
export function paintSkinArt(art: SkinArt): SkinPicture {
  const { width, height } = SKIN_SHEET_SIZE
  const data = new Uint8ClampedArray(width * height * 4)
  const paint = (rows: readonly string[], top: number, colours: Readonly<Record<string, string>>) => {
    rows.forEach((row, y) => {
      ;[...row.replaceAll(' ', '')].forEach((letter, x) => {
        if (letter !== '.') data.set([...rgbOf(colours[letter]), 255], ((top + y) * width + x) * 4)
      })
    })
  }
  paint(art.pieces, 0, art.pieceColours)
  paint(art.icons, SKIN_PIECE_SIZE, art.iconColours)
  return { width, height, data }
}

const toLinear = (channel: number) => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
const fromLinear = (c: number) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)
const luminanceOf = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** Contrast of two sRGB colours as WCAG counts it, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [la, lb] = [a, b].map((rgb) => luminanceOf(rgb.map(toLinear) as unknown as Rgb))
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** The worst contrast text in `hex` has against any visible pixel of a piece's centre. */
export function textContrast(picture: SkinPicture, piece: SkinPiece, insets: number, hex: string): number {
  const colour = rgbOf(hex)
  const { x, y, width, height } = skinPieceRect(piece)
  let worst = 21
  for (let row = y + insets; row < y + height - insets; row++) {
    for (let column = x + insets; column < x + width - insets; column++) {
      const i = (row * picture.width + column) * 4
      const [r, g, b, alpha] = picture.data.subarray(i, i + 4)
      if (alpha > 0) worst = Math.min(worst, contrastRatio(colour, [r, g, b]))
    }
  }
  return worst
}

/**
 * Recolour the window pieces: each pixel takes the tint's colour and keeps its
 * own luminance. Contrast is a matter of luminance alone, so text that reads on
 * a skin reads on every tint of it, pale or dark. The icons keep their colours:
 * a heart stays red.
 */
export function tintSkin(picture: SkinPicture, tint: string): SkinPicture {
  const colour = rgbOf(tint).map(toLinear) as unknown as Rgb
  const strength = luminanceOf(colour)
  const data = picture.data.slice()
  for (let i = 0; i < picture.width * SKIN_PIECE_SIZE * 4; i += 4) {
    const light = luminanceOf([toLinear(data[i]), toLinear(data[i + 1]), toLinear(data[i + 2])])
    const full = colour.map((c) => (strength > 0 ? (c * light) / strength : light))
    // Too bright a colour for the screen goes towards white instead of being cut off.
    const peak = Math.max(...full)
    const keep = peak > 1 ? (1 - light) / (peak - light) : 1
    full.forEach((c, channel) => {
      data[i + channel] = Math.round(fromLinear(light + (c - light) * keep))
    })
  }
  return { ...picture, data }
}

/** The picture of the built-in skin that `skin` is based on, in its tint. */
export function paintBaseSkin({ base, tint }: Pick<ResolvedUiSkin, 'base' | 'tint'>): SkinPicture {
  const picture = paintSkinArt(builtInSkinArt(base))
  return tint ? tintSkin(picture, tint) : picture
}

/** Load a project's own sheet. Rejects with what is wrong with it. */
export async function loadSkinPicture(path: string): Promise<SkinPicture> {
  const source = new ImageSource(toFetchUrl(path))
  await source.load()
  const { width, height } = SKIN_SHEET_SIZE
  const image = source.image
  if (image.width !== width || image.height !== height) {
    throw new Error(`it measures ${image.width} × ${image.height}, a skin picture has to be ${width} × ${height}`)
  }
  const pixels = pixelsOf(image)
  if (!pixels) throw new Error('its pixels cannot be read')
  return pixels.data
}
