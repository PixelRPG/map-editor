import type Gdk from '@girs/gdk-4.0'
import type { SpriteSetKind } from '@pixelrpg/engine'

import { type FigurePage, figurePage, isCleanCut, PAPER_EDGE, severalFigures, stripOf } from './drawn-figure.model.ts'
import { isOneDrawing, shrunkPicture } from './drawing.model.ts'
import { type PictureFile, pixelsOf, textureOf } from './drawing-picture.ts'
import { guessFigure } from './figure-guess.ts'
import { withoutPaper } from './paper.model.ts'
import { guessTiles } from './sheet-guess.ts'
import type { SheetPicture } from './sheet-profile.ts'
import type { SheetSlicing } from './sprite-set-import.model.ts'

/** The tile size asked first when the picture shows none of its own. */
const USUAL_TILE_SIZE = 16

/** A picture to look at and its pixels. */
export interface Picture {
  readonly texture: Gdk.Texture
  readonly pixels: SheetPicture
}

/** What was chosen, taken for one thing: a drawing, the figures on it, or a sheet. */
export interface Look {
  readonly picked: Picture
  /** The same without its paper, `null` when it has none. */
  readonly cut: Picture | null
  /** Drawn by hand: its paper goes, and it gets as small as a drawing, however it is cut. */
  readonly isDrawn: boolean
  /** `picked` is the chosen file itself, so the project can have that. */
  readonly isFile: boolean
}

/** One way to cut a {@link Look}. */
export interface ImportGuess {
  readonly look: Look
  readonly slicing: Required<SheetSlicing>
  readonly sure: boolean
}

const pictureOf = (pixels: SheetPicture): Picture => ({ pixels, texture: textureOf(pixels) })
const wholeOf = ({ width, height }: SheetPicture) => ({
  spriteWidth: width,
  spriteHeight: height,
  spacing: 0,
  margin: 0,
})

/** Guess what the chosen files are, best guess first; never empty. Several files are the pictures of one figure. */
export function guessImport(files: readonly PictureFile[], kind: SpriteSetKind): ImportGuess[] {
  if (files.length > 1) return [stripGuess(files.map(({ texture }) => figurePage(pixelsOf(texture))))]
  const [file] = files
  const picked = { texture: file.texture, pixels: pixelsOf(file.texture) }
  const { pixels } = picked
  const sheet: Look = { picked, cut: null, isDrawn: false, isFile: file.isPng }
  if (kind !== 'character') return guessTiles(pixels, USUAL_TILE_SIZE).map((guess) => ({ ...guess, look: sheet }))

  const figures = guessFigure(pixels)
  if (figures[0].sure) return figures.map((guess) => ({ ...guess, look: withCut(sheet) }))
  // A figure that spreads its arms beside one that stands is "one thing" to the coarse eye, so this comes first.
  const page = severalFigures(pixels)
  if (page || isOneDrawing(pixels)) {
    const small = page?.picked ?? shrunkPicture(pixels, PAPER_EDGE)
    const drawing = small === pixels ? sheet : { ...sheet, picked: pictureOf(small), isFile: false }
    const one = { look: withCut({ ...drawing, isDrawn: true }), slicing: wholeOf(small), sure: true }
    return page ? [stripGuess([page]), one] : [one]
  }
  return unclear(withCut(sheet), figures)
}

/** Neither a sheet whose layout is known nor clearly drawings. */
function unclear(look: Look, figures: readonly Omit<ImportGuess, 'look'>[]): ImportGuess[] {
  const { pixels } = look.picked
  // A sheet laid out in a way no figure rule knows still shows its cells.
  const cells = guessTiles(pixels, USUAL_TILE_SIZE).map(({ slicing }) => ({ slicing, sure: false }))
  const isWhole = ({ slicing }: Omit<ImportGuess, 'look'>) =>
    slicing.spriteWidth === pixels.width && slicing.spriteHeight === pixels.height
  // Taken for one picture at first, it is one: with its paper gone, however it is cut by hand then.
  const drawing = isWhole(figures[0]) ? { ...look, isDrawn: true } : look
  const isLarge = Math.max(pixels.width, pixels.height) > PAPER_EDGE
  const clear = look.cut?.pixels ?? pixels
  return [...figures, ...cells].flatMap(({ slicing, sure }, i) => {
    const guess = { slicing, sure }
    if (isWhole(guess)) return [{ ...guess, look: drawing }]
    // On a page as large as this, lines through a drawing cut it into crumbs.
    if (i > 0 && isLarge && !isCleanCut(clear, slicing)) return []
    return [{ ...guess, look }]
  })
}

function withCut(look: Look): Look {
  const cut = withoutPaper(look.picked.pixels)
  return cut ? { ...look, cut: pictureOf(cut) } : look
}

function stripGuess(pages: readonly FigurePage[]): ImportGuess {
  const strip = stripOf(pages)
  const hasPaper = pages.some(({ cut }) => cut !== null)
  const picked = pictureOf(hasPaper ? stripOf(pages, false).picture : strip.picture)
  const slicing = { spriteWidth: strip.width, spriteHeight: strip.height, spacing: 0, margin: 0 }
  const cut = hasPaper ? pictureOf(strip.picture) : null
  return { look: { picked, cut, isDrawn: true, isFile: false }, slicing, sure: true }
}
