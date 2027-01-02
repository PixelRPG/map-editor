import {
  changeBetween,
  packedChange,
  type Picture,
  type PixelChange,
  pictureOf,
  sizeOf,
  unpackedChange,
  withChange,
} from '@pixelrpg/drawing'
import { pieceOfSprite, spriteOfPiece } from '@pixelrpg/engine'

import type { PicturePlace, PiecePlace } from '../services/picture-edits.ts'
import { pictureUse } from '../services/sheet-users.ts'
import type { Paper } from './papers.ts'
import { pictureNamed } from './picture-names.ts'
import { type Answer, Refusal } from './tool.ts'
import type { Workbench } from './workbench.ts'

type Packed = ReturnType<typeof packedChange>

/** A paper that took the place of a picture of the game, pixel by pixel. */
export interface DrawnOver {
  readonly why: string
  /** The picture as an answer names it, "garden#188". */
  readonly name: string
  readonly place: PicturePlace | PiecePlace
  readonly before: Packed
  readonly after: Packed
}

/** Draws `paper` over the picture `name` of the game: whoever shows it shows the new one. */
export async function keptInstead(bench: Workbench, paper: Paper, name: string): Promise<Answer> {
  const { found, place, now, change } = await paperOver(bench, paper, name, 'instead_of')
  return drawnOver(bench, { why: `"${found}" looks as on the paper "${paper.name}"`, name: found, place }, now, change)
}

/** The picture `name` of the game, and what `paper` would change in it. `field` is where somebody named it. */
export async function paperOver(bench: Workbench, paper: Paper, name: string, field: string) {
  const views = Object.values(paper.views)
  if (paper.kind !== 'picture' || views.length !== 1) {
    throw new Refusal(`${field} takes a paper with one picture, and "${paper.name}" is ${kindOf(paper)}.`)
  }
  const { name: found, place } = await placeCalled(bench, name, field)
  const now = readOf(bench, place) ?? gone(found)
  const [next, [own, its]] = [
    pictureOf(views[0]),
    [sizeOf(views[0]), now].map(({ width, height }) => `${width}x${height}`),
  ]
  if (own !== its) {
    throw new Refusal(
      `"${found}" is ${its}, and the paper "${paper.name}" is ${own}. Begin one with draw "from": "${found}".`,
    )
  }
  const change = changeBetween(now, next)
  if (change.cells.length === 0) throw new Refusal(`"${found}" looks like that already.`)
  return { found, place, now, next, change }
}

/** Gives back the picture that `step` drew over, unless somebody drew there since. */
export function drawnBack(bench: Workbench, step: DrawnOver, called: string): Answer {
  const { why, name, place, before, after } = step
  const now = readOf(bench, place) ?? gone(name)
  const box = { left: 0, top: 0, width: now.width, height: now.height }
  const [back, done] = [before, after].map((packed) => unpackedChange(packed, box))
  if (!back || !done) throw new Refusal(`"${called}" cannot be read any more.`)
  if (changeBetween(now, withChange(now, done)).cells.length > 0) {
    throw new Refusal(`"${name}" was drawn on again since "${called}". Somebody worked on it, so it stays.`)
  }
  return drawnOver(bench, { why: `Taken back: ${why}`, name, place }, now, back)
}

function drawnOver(
  bench: Workbench,
  step: Pick<DrawnOver, 'why' | 'name' | 'place'>,
  now: Picture,
  change: PixelChange,
): Answer {
  const before = packedChange(changeBetween(withChange(now, change), now))
  // First what takes it back, for without it nothing is drawn over.
  const kept = bench.kept.keep({ ...step, before, after: packedChange(change) })
  if (bench.store.pictures.change(step.place, change) === null) {
    bench.kept.drop(kept)
    throw new Refusal('It could not be stored: the folder of the game cannot be written. The paper is still there.')
  }
  return { text: `${step.why}, ${seenAt(bench, step.place)}. Done as ${kept}; {"undo": "${kept}"} takes it back.` }
}

export const readOf = ({ store }: Workbench, place: DrawnOver['place']) => store.pictures.read(place)

export function gone(name: string): never {
  throw new Refusal(`The picture "${name}" is not in the game any more, or cannot be read.`)
}

const kindOf = ({ kind, views }: Paper) =>
  kind === 'picture' ? `${Object.keys(views).length} views: ${Object.keys(views).join(', ')}` : `a ${kind}`

/** Where a picture of a sheet is that somebody named, all its tiles where it has several. */
export async function placeCalled(
  bench: Workbench,
  called: string,
  field: string,
): Promise<Pick<DrawnOver, 'name' | 'place'>> {
  const { name, figure } = await pictureNamed(bench, called)
  const [, spriteSetId, number] = /^(.+)#(\d+)$/.exec(name) ?? []
  const sheet = spriteSetId ? bench.store.resource?.spriteSets.get(spriteSetId)?.data : undefined
  if (!sheet || sheet.kind === 'character') {
    throw new Refusal(
      `${field} is "${called}", ${sheet || figure?.sheetId ? 'one step of a figure, and it would change in that step only' : 'which is on no sheet of the game'}. ` +
        'It takes a picture of a sheet, "garden#188" or "garden:Sign".',
    )
  }
  const spriteId = Number(number)
  const piece = pieceOfSprite(sheet, spriteId)?.piece
  if (!piece) return { name, place: { spriteSetId, spriteId } }
  const { columns, rows } = piece
  const spriteIds = Array.from({ length: columns * rows }, (_, i) =>
    spriteOfPiece(sheet, piece, i % columns, Math.floor(i / columns)),
  )
  return { name, place: { spriteSetId, spriteIds, columns } }
}

/** Who shows the picture now, so nobody is surprised where else it changed. */
export function seenAt({ store }: Workbench, place: DrawnOver['place']): string {
  const { maps, times, things, items } = pictureUse(place, store.data ?? {}, store.mapDatas())
  const counted = (count: number, one: string) => (count > 0 ? [`${count} ${count === 1 ? one : `${one}s`}`] : [])
  const parts = [
    ...(times > 0 ? [`${counted(times, 'time')} on ${counted(maps, 'map')}`] : []),
    ...counted(things, 'thing'),
    ...counted(items, 'item'),
  ]
  return parts.length > 0 ? `seen ${parts.join(', ')}` : 'seen nowhere in the game yet'
}
