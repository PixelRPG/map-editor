import { type Drawing, joinedPicture, legendLines, pictureOf, type Size, sizeOf, withRulers } from '@pixelrpg/drawing'
import {
  type BuildingPlan,
  pictureOfBuilding,
  sameJsonValue,
  type SheetBuilding,
  type SpriteSetData,
  usualAbove,
} from '@pixelrpg/engine'

import { placeForPiece, sheetsOfPieces } from '../services/own-pieces.ts'
import {
  type PieceOnSheet,
  pieceOnSheet,
  placeOfPiece,
  putPiece,
  spritesOf,
  takePieceOut,
} from '../services/piece-on-sheet.ts'
import { uniqueIdFrom } from '../services/project-store-sprite-sets.ts'
import { isUsed, pictureUsers, type SheetUsers } from '../services/sheet-users.ts'
import type { Asked } from './asked.ts'
import { colourWords } from './building/building-colours.ts'
import { buildingsOf, hasPaint } from './building/palette.ts'
import { edgeWords, type Grows, growsAsked, growsWords, planOfPaper, sizesOf } from './grows.ts'
import { type Looks, looksAsked, type MoreTile } from './grows-looks.ts'
import { onGround, together } from './looks.ts'
import type { Paper } from './papers.ts'
import { solidTiles } from './solid-tiles.ts'
import { isSamePiece, readPiece, type StoredPiece, storedPiece } from './stored-piece.ts'
import { type Answer, Refusal } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** What `keep_picture` put on a sheet. */
export interface Kept extends Answer {
  /** The sheet it is on. */
  readonly sheet: string
  /** What is told last. */
  readonly after?: string
}

/** A picture of several tiles that came, went, or took the place of another one, with its building. */
export interface LargeStep {
  readonly why: string
  readonly from: StoredPiece | null
  readonly to: StoredPiece | null
}

/** So many letters an answer has for one picture at most. */
const MOST_LETTERS = 128 * 128

/** Whether it is one picture that lies over several tiles. */
export function isOfTiles({ kind, views }: Paper, bench: Workbench): boolean {
  const [drawing, ...others] = Object.values(views)
  const [{ width, height }, tile] = [sizeOf(drawing), bench.tile()]
  return (
    kind === 'picture' &&
    others.length === 0 &&
    width % tile.width === 0 &&
    height % tile.height === 0 &&
    (width > tile.width || height > tile.height)
  )
}

/** As one that is painted as a whole, on the sheet somebody named or on that of all large drawings, as the maker does it. */
export async function keptAsPiece(bench: Workbench, paper: Paper, name: string, asked: Asked): Promise<Kept> {
  const [drawing] = Object.values(paper.views)
  const size = inTiles(drawing, bench)
  const solid = solidTiles(asked, size)
  const grows = asked.has('grows') ? await grownAsked(bench, drawing, asked, size) : null
  const sheet = sheetFor(bench, bench.tile(), asked)
  if (sheet && sheet.columns < size.columns) {
    asked.refuse('sheet', `is "${sheet.id}" with ${sheet.columns} tiles in a row, and this picture has ${size.columns}`)
  }
  const old = builtBefore(bench, name, sheet, asked)
  const painted = old ? shownBy(bench, old.spriteSetId, spritesOf(old)) : ''
  const more = grows?.more ?? []
  const place = placeFor(bench, size, { name, sheet, old, painted, more }, asked)
  const { cells, others, isNew, spriteSetId, across, piece } = place
  const to: PieceOnSheet = {
    ...{ spriteSetId, across },
    piece: { ...piece, ...(size.above ? { above: size.above } : {}) },
    // Who stands behind a tree is seen under its crown, so only the trunk is in the way.
    sprites: cells.map((cell, i) => ({ ...cell, name, ...(solid.has(i) ? { solid: true } : {}) })),
    picture: pictureOf(drawing),
    ...(grows && {
      building: buildingOf(bench, name, size, grows, { cells: [...cells, ...others], spriteSetId, old: old?.building }),
    }),
    ...(more.length > 0 && {
      more: {
        sprites: others.map((cell, i) => ({
          ...cell,
          name,
          ...(solid.has(more[i].like ?? -1) ? { solid: true } : {}),
        })),
        picture: joinedPicture(
          more.map((one) => pictureOf(one.drawing)),
          1,
        ),
      },
    }),
  }
  const first = cells[0].id
  const { id, step } = await stepFrom(bench, `"${name}", ${spriteSetId}#${first}`, old, to, isNew)
  const there = painted ? `, also where it is painted: ${painted}` : ''
  const begin = `"${name}" is in the game, as ${id}#${first}${old ? ` in the place of the one before${there}` : ''}.`
  const both = grows && (await bothSizes(bench, drawing, planOfPaper(size, grows), grows, to))
  const text = [
    begin,
    ...sameNameWords(bench, name, id),
    both ? both.text[0] : `One paints it on a map as a whole, ${size.columns}x${size.rows} tiles.`,
    ...(size.above
      ? [`Who goes behind it is hidden by its upper ${size.above === 1 ? 'row' : `${size.above} rows`} of tiles.`]
      : []),
    ...(both && solid.size === 0 ? ['One walks through it: "solid" is not said.'] : []),
    `Done as ${step}; {"undo": "${step}"} takes it back.`,
  ].join(' ')
  return { sheet: id, text, ...(both && { after: both.text.slice(1).join('\n'), pictures: both.pictures }) }
}

type Grown = Grows & Looks

/** How it grows, and what it can look like. */
async function grownAsked(bench: Workbench, drawing: Drawing, asked: Asked, size: InTiles): Promise<Grown> {
  const grows = growsAsked(asked, size)
  const paper = (name: string) => {
    const views = Object.values(bench.papers.find(name)?.views ?? {})
    return views.length === 1 ? views[0] : undefined
  }
  return { ...grows, ...looksAsked(asked, drawing, size, grows, { paper, ramps: await bench.ramps() }) }
}

interface InTiles {
  readonly columns: number
  readonly rows: number
  /** How many of its rows are above the hero. */
  readonly above: number
}

function inTiles(drawing: Drawing, bench: Workbench): InTiles {
  const [{ width, height }, tile] = [sizeOf(drawing), bench.tile()]
  const rows = height / tile.height
  return { columns: width / tile.width, rows, above: usualAbove(rows) }
}

/** Where it goes: into the tiles of the `old` one it takes the place of, where it is as large, else where there is room. */
function placeFor(
  bench: Workbench,
  { columns, rows }: InTiles,
  by: {
    readonly name: string
    readonly sheet?: SpriteSetData
    readonly old: PieceOnSheet | null
    readonly painted: string
    readonly more: readonly MoreTile[]
  },
  asked: Asked,
) {
  const { name, sheet, old, painted, more } = by
  if (old?.piece.columns === columns && old.piece.rows === rows) {
    const cells = old.sprites.map(({ id, col, row }) => ({ id, col, row }))
    const { col, row } = old.piece
    return {
      ...old,
      isNew: false,
      cells,
      piece: { col, row, columns, rows },
      others: othersBeside(bench, old, more, asked),
    }
  }
  if (old && painted) {
    const its = `${old.piece.columns}x${old.piece.rows}`
    asked.refuse(
      'name',
      `is "${name}", ${its} tiles and painted already: ${painted}. This one has ${columns}x${rows}, and a map keeps its tiles. Take another name, or make it ${its}`,
    )
  }
  // What else it has goes right below it.
  const below = Math.ceil(more.length / columns)
  const freed = old ? spritesOf(old) : []
  const place = placeForPiece(bench.store, { ...bench.tile(), columns, rows: rows + below }, sheet, freed)
  if (old && old.spriteSetId !== place.spriteSetId) {
    asked.refuse('name', `is "${name}", as one on "${old.spriteSetId}", and this one is too wide for that sheet`)
  }
  const count = columns * rows
  const [cells, others] = [place.cells.slice(0, count), place.cells.slice(count, count + more.length)]
  return { ...place, piece: { ...place.piece, rows }, cells, others }
}

/** The tiles for `more` where its picture stays in its place: what a map may show keeps its tile, the rest finds room. */
function othersBeside(bench: Workbench, old: PieceOnSheet, more: readonly MoreTile[], asked: Asked) {
  const before = new Map(moreKeys(old).map(({ key, sprite }) => [key, sprite]))
  const gone = [...before].flatMap(([key, sprite]) => (more.some((one) => one.key === key) ? [] : [sprite]))
  const by = shownBy(bench, old.spriteSetId, gone)
  if (by) {
    const why = `leaves out a window or a colour of before that is painted: ${by}. Keep it, or take another name`
    asked.refuse('grows', why)
  }
  const added = more.filter(({ key }) => !before.has(key))
  const columns = Math.min(added.length, old.piece.columns)
  const sheet = bench.store.resource?.spriteSets.get(old.spriteSetId)?.data ?? undefined
  const free =
    added.length > 0
      ? placeForPiece(bench.store, { ...bench.tile(), columns, rows: Math.ceil(added.length / columns) }, sheet, gone)
          .cells
      : []
  return more.map(({ key }) => {
    const { id, col, row } = before.get(key) ?? free[added.findIndex((one) => one.key === key)]
    return { id, col, row }
  })
}

/** What each of its tiles beside the picture is for, as {@link MoreTile.key} says it. */
function moreKeys({ sprites, building, more }: PieceOnSheet) {
  const { colours = [], windows } = building ?? {}
  const keys = new Map<number, string>(windows?.tiles.map((tile) => [tile, 'window']))
  for (const { id, names, tiles } of colours) {
    for (const [i, look] of tiles.entries()) {
      if (i === 0) continue
      look.forEach((tile, at) => {
        const like = sprites.findIndex((sprite) => sprite.id === tiles[0][at])
        keys.set(tile, `${id}/${names[i].toLowerCase()}/${like}`)
      })
    }
  }
  return (more?.sprites ?? []).map((sprite) => ({ key: keys.get(sprite.id) ?? '', sprite }))
}

/** A map takes the sheets it has before another one, so a name two of them have has to say which. */
function sameNameWords({ store }: Workbench, name: string, id: string): string[] {
  const others = [...(store.resource?.spriteSets ?? [])].flatMap(([other, set]) =>
    other !== id && set.data && set.data.kind !== 'character' && hasPaint(set, name) ? [`"${other}"`] : [],
  )
  if (others.length === 0) return []
  return [
    `To paint it say "${id}:${name}": ${others.join(', ')} ${others.length > 1 ? 'have' : 'has'} one of that name as well.`,
  ]
}

/** The building, in the numbers of its sheet. */
function buildingOf(
  { store }: Workbench,
  name: string,
  size: InTiles,
  { more: _more, ...grows }: Grown,
  on: {
    readonly cells: readonly { readonly id: number }[]
    readonly spriteSetId: string
    readonly old?: SheetBuilding
  },
): SheetBuilding {
  const there: unknown = store.resource?.spriteSets.get(on.spriteSetId)?.data?.buildings
  const taken = new Set((Array.isArray(there) ? there : []).map((one: Partial<SheetBuilding> | null) => one?.id ?? ''))
  const id = on.old?.id ?? uniqueIdFrom(name, taken, 'building', store.idMark())
  const idsOf = (tiles: readonly number[]) => tiles.map((at) => on.cells[at].id)
  const tiles = planOfPaper(size, grows).tiles.map((rows) => rows.map(idsOf))
  const { windows, colours } = grows
  return {
    ...{ id, name, tiles, ...(size.above ? { above: size.above } : {}), ...grows },
    ...(windows && { windows: { ...windows, tiles: idsOf(windows.tiles) } }),
    ...(colours && { colours: colours.map((part) => ({ ...part, tiles: part.tiles.map(idsOf) })) }),
  }
}

/** What a model and a person see of it at once: how it grows, where its edges do not fit, and both sizes. */
async function bothSizes(
  bench: Workbench,
  paper: Drawing,
  plan: BuildingPlan,
  grows: Grown,
  { building }: PieceOnSheet,
) {
  const sizes = sizesOf(
    paper,
    plan,
    grows.more.map(({ drawing }) => drawing),
  )
  const [{ size: least, drawing: smallest }, { size, drawing: next }] = [sizes.least, sizes.next]
  const jumps = edgeWords(paper, plan)
  const door = grows.door ? ` Its door is at column ${grows.door.x} row ${grows.door.y}.` : ''
  const text = [
    `"build" paints it as big as its box: it gets ${growsWords(grows)}, counted from 0, smallest ${least}, next ${size}.${door}${building ? looksWords(building) : ''}`,
    ...(jumps.length > 0
      ? [`Maybe look again, if it is not meant so: ${jumps.join('; ')}.`]
      : ['Where its tiles repeat, the edges fit.']),
  ]
  if (bench.pictures !== 'none') {
    const [hero, ground] = [await bench.hero(), await bench.ground()]
    return {
      text,
      pictures: together(
        onGround(
          [[smallest, next, ...(sizes.recoloured ? [sizes.recoloured.drawing] : [])]],
          { ground, hero },
          bench.pictures,
        ),
        bench.pictures,
      ),
    }
  }
  const { width, height } = sizeOf(next)
  if (width * height > MOST_LETTERS) {
    return { text: [...text, 'It is too large for letters here: paint it, and look_at_place shows it.'] }
  }
  const letters = [
    `Smallest, ${least} tiles:\n${withRulers(smallest)}`,
    `Next, ${size} tiles:\n${withRulers(next)}`,
    `The colours of both: ${legendLines(next)
      .filter((line) => !line.endsWith(' 0'))
      .join(' · ')}`,
  ]
  return { text: [...text, ...letters] }
}

/** Which windows it has, and how one names it in another colour. */
function looksWords({ name, windows, colours = [] }: SheetBuilding): string {
  const parts = colours.map(({ names, ...part }) => ({
    ...part,
    colours: names.map((one) => ({ name: one, tile: 0 })),
  }))
  const last = parts[0]?.colours.at(-1)
  const rows = windows?.rows.join(' and ')
  return [
    ...(windows ? [` A window comes in every second column of row ${rows}.`] : []),
    ...(last
      ? [` It has ${colourWords(parts)}: paint "${name}, ${last.name.toLowerCase()} ${parts[0].name.toLowerCase()}".`]
      : []),
  ].join('')
}

/** The building of that name this one takes the place of, with its picture; `null` where there is none. */
function builtBefore(
  bench: Workbench,
  name: string,
  sheet: SpriteSetData | undefined,
  asked: Asked,
): PieceOnSheet | null {
  const sheets = bench.store.resource?.spriteSets
  for (const data of sheet ? [sheet] : sheetsOfPieces(bench.store)) {
    const set = sheets?.get(data.id)
    const found = (set ? buildingsOf(set) : []).find((one) => one.name.toLowerCase() === name.toLowerCase())
    if (!found) continue
    const piece = pictureOfBuilding(data, found.stamp.building.plan)
    const old = piece && pieceOnSheet(bench.store, data.id, piece)
    if (old) return old
    asked.refuse('name', `is "${name}", and "${data.id}" has a building of that name, made of its single tiles`)
  }
  return null
}

/** Takes back what a call put on a sheet as `called`, the picture and the building in one. */
export async function largeStepBack(bench: Workbench, { why, from, to }: LargeStep, called: string): Promise<Answer> {
  const [now, next] = [to, from].map((one) => one && readPiece(one, called))
  if (now) {
    const there = pieceOnSheet(bench.store, now.spriteSetId, now.piece)
    if (!there) throw new Refusal(`${why} is not in the game any more.`)
    if (!isSamePiece(there, now)) {
      throw new Refusal(`${why} was changed again since "${called}". Somebody worked on it, so it stays.`)
    }
  }
  const isLeft = now && !(next && sameJsonValue(placeOfPiece(next), placeOfPiece(now)))
  const kept = new Set(next && !isLeft ? spritesOf(next).map(({ id }) => id) : [])
  const by =
    now &&
    shownBy(
      bench,
      now.spriteSetId,
      spritesOf(now).filter(({ id }) => !kept.has(id)),
    )
  if (by) throw new Refusal(`${why} is still painted: ${by}. Take that back first, {"undo": "b1"} in build.`)
  if (next && isTaken(bench, next, now)) {
    throw new Refusal(`Something else is in the place of ${why} now, so it does not come back.`)
  }
  const said = why.startsWith(BACK) ? why.slice(BACK.length) : `${BACK}${why}`
  const { step } = await stepFrom(bench, said, now, next)
  const begin = why.startsWith(BACK) ? `There again: ${said}` : said
  return { text: `${begin}. Done as ${step}; {"undo": "${step}"} takes it back.` }
}

const BACK = 'Taken back: '

/** Whether another picture has one of its tiles. */
function isTaken({ store }: Workbench, next: PieceOnSheet, now: PieceOnSheet | null): boolean {
  const there = store.resource?.spriteSets.get(next.spriteSetId)?.data?.sprites ?? []
  const own = new Set(now ? spritesOf(now).map(({ id }) => id) : [])
  return there.some(({ id }) => !own.has(id) && spritesOf(next).some((sprite) => sprite.id === id))
}

/** Does it and keeps what takes it back: both or none. */
async function stepFrom(
  bench: Workbench,
  why: string,
  from: PieceOnSheet | null,
  to: PieceOnSheet | null,
  isNewSheet?: boolean,
): Promise<{ readonly id: string; readonly step: string }> {
  const change = async (before: PieceOnSheet | null, after: PieceOnSheet | null, isNew?: boolean) => {
    if (after) return putPiece(bench.store, before, after, isNew)
    return before && takePieceOut(bench.store, before) ? before.spriteSetId : null
  }
  const id = (await change(from, to, isNewSheet)) ?? cannotStore()
  // As it is there now, for that is what the way back looks for.
  const there = to && (pieceOnSheet(bench.store, id, to.piece) ?? cannotStore())
  try {
    return { id, step: bench.kept.keep({ why, from: from && storedPiece(from), to: there && storedPiece(there) }) }
  } catch (error) {
    await change(there, from)
    throw error
  }
}

/** Who shows one of `sprites`, by the names a person knows, `''` for nobody. */
function shownBy({ store }: Workbench, spriteSetId: string, sprites: PieceOnSheet['sprites']): string {
  const ids = sprites.map(({ id }) => id)
  const users = pictureUsers({ spriteSetId, ids, animations: [] }, store.data ?? {}, store.mapDatas())
  return isUsed(users) ? namesOf(users).join(', ') : ''
}

const namesOf = ({ maps, things, items, scenes }: SheetUsers) => [...maps, ...things, ...items, ...scenes]

/** The sheet somebody named, `undefined` for the one of all drawings. */
export function sheetFor(bench: Workbench, size: Size, asked: Asked): SpriteSetData | undefined {
  const id = asked.text('sheet')
  if (id === undefined) return undefined
  const data = bench.store.resource?.spriteSets.get(id)?.data
  if (!data) return asked.refuse('sheet', `is "${id}", and there is no such sheet. Leave it out for a new one`)
  if (data.kind === 'character') return asked.refuse('sheet', `is "${id}", a figure`)
  if (data.spriteWidth === size.width && data.spriteHeight === size.height) return data
  const [own, its] = [`${size.width}x${size.height}`, `${data.spriteWidth}x${data.spriteHeight}`]
  return asked.refuse('sheet', `is "${id}" with pictures of ${its}, and this one is ${own}`)
}

export function cannotStore(): never {
  throw new Refusal('It could not be stored: the folder of the game cannot be written. The paper is still there.')
}
