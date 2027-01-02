import { type Drawing, drawingOf, emptyPicture, mirrored, WAYS, withLaidOn } from '@pixelrpg/drawing'
import { type Facing, pieceOfSprite, type SheetPoints, spriteOfPiece, wornFrame } from '@pixelrpg/engine'

import type { Paper } from './papers.ts'
import { Refusal } from './tool.ts'
import { cellOf, type SheetOfGame, standingCell, type Workbench } from './workbench.ts'

/** A picture somebody named, of the game or on a paper. */
export interface NamedPicture {
  readonly name: string
  readonly drawing: Drawing
  /** What is known of the figure it shows. */
  readonly figure?: {
    /** The sheet of the game it is on; absent on a paper. */
    readonly sheetId?: string
    /** Where somebody said its hand and head are. */
    readonly points?: SheetPoints
    /** Nobody drew this side: it is the other one in a mirror. */
    readonly isMirrored?: boolean
  }
}

/** How a picture is named, for every tool that takes one. */
export const HOW_TO_NAME =
  '"garden#168" (picture 168 of a sheet, whole if it has several tiles), "garden:Tree" (by its name), ' +
  '"people-child/left" (a figure standing), "people-child/walk" (all its steps), "hat" or "hat/down" (a paper)'

/** The pictures `name` stands for: one, or several for a walk or for a paper with many views. */
export async function picturesNamed(bench: Workbench, name: string): Promise<readonly NamedPicture[]> {
  const [, sheetId, sign, rest] = /^([^#:/]+)(?:([#:/])(.+))?$/.exec(name.trim()) ?? []
  if (!sheetId) throw new Refusal(`"${name}" names no picture. Write one of: ${HOW_TO_NAME}.`)
  const paper = /^[a-z0-9-]+$/.test(sheetId) && sign !== '#' && sign !== ':' ? bench.papers.find(sheetId) : null
  const sheet = await bench.sheet(sheetId)
  // A kept walk is a sheet and a paper of one name: what the paper does not know may be on the sheet.
  if (paper && (!sheet || rest === undefined || Object.hasOwn(paper.views, rest))) return viewsOf(paper, rest)
  if (!sheet) {
    const ids = [...(bench.store.resource?.spriteSets.keys() ?? [])].join(', ')
    const papers = bench.papers.names().join(', ') || 'none'
    throw new Refusal(`There is no sheet or paper "${sheetId}". Sheets: ${ids}. Papers: ${papers}.`)
  }
  if (sheet.data.kind === 'character' && sign !== '#' && sign !== ':') return ofFigure(sheet, rest)
  const id = spriteCalled(sheet.data, sign, rest)
  if (id === undefined) {
    throw new Refusal(`There is no picture "${name}". ${whatIsOn(sheet)}`)
  }
  return [{ name: `${sheetId}#${id}`, drawing: drawingOf(wholePicture(sheet, id)) }]
}

/** The one picture `name` stands for. */
export async function pictureNamed(bench: Workbench, name: string): Promise<NamedPicture> {
  const [first, ...others] = await picturesNamed(bench, name)
  if (others.length > 0) {
    const names = [first, ...others].map((one) => one.name).join(', ')
    throw new Refusal(`"${name}" are several pictures: ${names}. Name one of them.`)
  }
  return first
}

function viewsOf({ name, views, points }: Paper, view: string | undefined): NamedPicture[] {
  const names = Object.keys(views)
  const figure = { points }
  if (view === undefined) {
    return names.map((one) => ({ name: names.length > 1 ? `${name}/${one}` : name, drawing: views[one], figure }))
  }
  if (!Object.hasOwn(views, view)) {
    throw new Refusal(`The paper "${name}" has no view "${view}". There are: ${names.join(', ')}.`)
  }
  return [{ name: `${name}/${view}`, drawing: views[view], figure }]
}

function ofFigure(sheet: SheetOfGame, what = 'down'): NamedPicture[] {
  const { characterAnimations = [], points } = sheet.data
  const picture = (id: number, name: string) => ({ name: `${sheet.id}/${name}`, drawing: drawingOf(cellOf(sheet, id)) })
  const side = (way: Facing): NamedPicture | null => {
    const frame = wornFrame(characterAnimations, way)
    if (!frame) return null
    const { name, drawing } = picture(frame.spriteId, way)
    const isMirrored = frame.mirrored === true
    return {
      name,
      drawing: isMirrored ? mirrored(drawing) : drawing,
      figure: { sheetId: sheet.id, points, isMirrored },
    }
  }
  if (what === 'standing') return WAYS.map((way) => side(way) ?? picture(standingCell(sheet.data, way), way))
  if (what === 'walk') return sheet.data.sprites.map(({ id }) => picture(id, `#${id}`))
  const seen = WAYS.some((way) => way === what) && side(what as Facing)
  if (seen) return [seen]
  throw new Refusal(
    `"${sheet.id}/${what}" is no picture of this figure. There are: ${WAYS.join(', ')}, standing, walk.`,
  )
}

/** All tiles of a tall picture together; a tile by itself otherwise. */
function wholePicture(sheet: SheetOfGame, id: number) {
  const { data } = sheet
  const piece = pieceOfSprite(data, id)?.piece
  if (!piece) return cellOf(sheet, id)
  const { spriteWidth: width, spriteHeight: height } = data
  const [columns, rows] = [piece.columns, piece.rows]
  const laid = Array.from({ length: columns * rows }, (_, i) => {
    const [x, y] = [i % columns, Math.floor(i / columns)]
    return { place: { row: y * height, column: x * width }, picture: cellOf(sheet, spriteOfPiece(data, piece, x, y)) }
  })
  return withLaidOn(emptyPicture({ width: columns * width, height: rows * height }), laid)
}

export type Sprite = SheetOfGame['data']['sprites'][number]

const isWord = (one: string | undefined, word: string) => one?.toLowerCase() === word.toLowerCase()

/** The number of the picture that `#188` or `:Sign` means on a sheet. One of that name wins over one the sheet has that word for. */
export function spriteCalled({ sprites }: SheetOfGame['data'], sign?: string, word = ''): number | undefined {
  if (sign === '#') return sprites.find(({ id }) => id === Number(word))?.id
  const found =
    sprites.find(({ name }) => isWord(name, word)) ??
    sprites.find(({ tags = [] }) => tags.some((tag) => isWord(tag, word)))
  return found?.id
}

const wordsOf = ({ tags = [] }: Sprite) => tags.join('/')

/** Some pictures of a sheet, those with one name or the same words together: `Long table 12-15`. */
export const inGroups = (
  sprites: readonly Sprite[],
  called = (sprite: Sprite) => sprite.name || wordsOf(sprite),
): string[] => [...Map.groupBy(sprites, called)].map(([word, some]) => `${word} ${numbersOf(some.map(({ id }) => id))}`)

/** Its pictures by name, and those without one by the words the sheet has for them: `Path 0-126`, `floor 234-237`. */
export function whatIsOn({ id, data }: Pick<SheetOfGame, 'id' | 'data'>): string {
  if (data.sprites.length === 0) return `${id} has no pictures.`
  const [named, others] = [data.sprites.filter(({ name }) => name), data.sprites.filter(({ name }) => !name)]
  const [worded, silent] = [others.filter(({ tags }) => tags?.length), others.filter(({ tags }) => !tags?.length)]
  const lines = [
    ...inGroups(named),
    ...(worded.length > 0
      ? [
          `without a name, by the words of the sheet, each to take as "${id}#${worded[0].id}": ${inGroups(worded).join(', ')}`,
        ]
      : []),
    ...(silent.length > 0 ? [`without a name ${aboutWhich(silent.map(({ id: at }) => at))}`] : []),
  ]
  return `On ${id} are: ${lines.join('; ')}.`
}

/** So many runs of numbers are written out where nobody looks for one of them. */
const MOST_RUNS = 5

/** `0-3, 7`, and `41 between 3 and 90` for what is scattered over a sheet: the picture beside it shows them. */
function aboutWhich(numbers: readonly number[]): string {
  const all = numbersOf(numbers)
  if (all.split(', ').length <= MOST_RUNS) return all
  return `${numbers.length} between ${Math.min(...numbers)} and ${Math.max(...numbers)}`
}

/** `0-3, 7` for 0, 1, 2, 3 and 7. */
export function numbersOf(numbers: readonly number[]): string {
  const runs = [...numbers]
    .sort((a, b) => a - b)
    .reduce<[from: number, to: number][]>((all, number) => {
      const last = all.at(-1)
      if (last && last[1] === number - 1) last[1] = number
      else all.push([number, number])
      return all
    }, [])
  return runs.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(', ')
}
