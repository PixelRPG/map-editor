import { type Drawing, drawingOf, emptyPicture, WAYS, withLaidOn } from '@pixelrpg/drawing'
import { pieceOfSprite, spriteOfPiece } from '@pixelrpg/engine'

import type { Paper } from './papers.ts'
import { Refusal } from './tool.ts'
import { cellOf, type SheetOfGame, standingCell, type Workbench } from './workbench.ts'

/** A picture somebody named, of the game or on a paper. */
export interface NamedPicture {
  readonly name: string
  readonly drawing: Drawing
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
  const id = sign === '#' ? Number(rest) : sheet.data.sprites.find((sprite) => isCalled(sprite, rest))?.id
  if (id === undefined || !sheet.data.sprites.some((sprite) => sprite.id === id)) {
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

function viewsOf({ name, views }: Paper, view: string | undefined): NamedPicture[] {
  const names = Object.keys(views)
  if (view === undefined) {
    return names.map((one) => ({ name: names.length > 1 ? `${name}/${one}` : name, drawing: views[one] }))
  }
  if (!Object.hasOwn(views, view)) {
    throw new Refusal(`The paper "${name}" has no view "${view}". There are: ${names.join(', ')}.`)
  }
  return [{ name: `${name}/${view}`, drawing: views[view] }]
}

function ofFigure(sheet: SheetOfGame, what = 'down'): NamedPicture[] {
  const picture = (id: number, name: string) => ({ name: `${sheet.id}/${name}`, drawing: drawingOf(cellOf(sheet, id)) })
  if (what === 'standing') return WAYS.map((way) => picture(standingCell(sheet.data, way), way))
  if (what === 'walk') return sheet.data.sprites.map(({ id }) => picture(id, `#${id}`))
  const isWay = sheet.data.characterAnimations?.some(({ id }) => id === `idle-${what}`)
  if (isWay) return [picture(standingCell(sheet.data, what), what)]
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

type Sprite = SheetOfGame['data']['sprites'][number]

const isCalled = ({ name, tags = [] }: Sprite, word = '') =>
  [name, ...tags].some((one) => one?.toLowerCase() === word.toLowerCase())

/** Its pictures by name, the numbers of those that have none together: `Path 0-126, Tree 168`. */
export function whatIsOn({ id, data }: SheetOfGame): string {
  const names = Map.groupBy(data.sprites, ({ name }) => name ?? '')
  const lines = [...names].map(
    ([name, sprites]) => `${name || 'without a name'} ${numbersOf(sprites.map(({ id: at }) => at))}`,
  )
  return `On ${id} are: ${lines.join('; ')}.`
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
