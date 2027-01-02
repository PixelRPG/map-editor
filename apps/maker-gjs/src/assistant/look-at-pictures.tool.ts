import { DrawingError, DrawingProblem, inOneLegend, pictureOf, scaledUp, sizeOf } from '@pixelrpg/drawing'
import {
  hasDoor,
  pieceOfSprite,
  pictureOfBuilding,
  picturesOfBuildings,
  tilesBesidePictures,
  type SheetPiece,
  smallestSize,
} from '@pixelrpg/engine'
import { namesInPiece } from '@pixelrpg/engine/stage'

import { wholePicture } from '../services/whole-picture.ts'
import { Asked } from './asked.ts'
import { colourWords } from './building/building-colours.ts'
import { coloursSeen } from './building/colours-seen.ts'
import { type BuildingPaint, buildingsOf } from './building/palette.ts'
import { pointHints, pointsAsked, POINTS_FIELD, sideRows, sidesOf, wayThere } from './hand-and-head.ts'
import { differenceWords, inWords, onGround, together, walkWords, withGrid } from './looks.ts'
import { chosenWords, couldWords, movementWords, movesNow, stepWords, strips, stripWords } from './movement-words.ts'
import { HOW_TO_NAME, type NamedPicture, numbersOf, picturesNamed, whatIsOn } from './picture-names.ts'
import { picturesByWord } from './pictures-by-word.ts'
import { type Answer, Refusal, type Tool } from './tool.ts'
import type { SheetOfGame, Workbench } from './workbench.ts'

/** So many pictures at once, or nobody finds their way in the answer. */
const MOST = 16
/** Of more pictures it is only said how they move, and not each step. */
const MOST_WITH_STEPS = 4

/** What pictures there are, and any of them as letters. */
export const lookAtPicturesTool: Tool = {
  name: 'look_at_pictures',
  isReading: true,
  description:
    'Without fields: the sheets of the game, its papers and the colours it has. With "sheet": what is on that sheet. ' +
    'With "words": where the pictures of a table are, and which of them are in the way. ' +
    'With "pictures": each of them as letters, to learn from or to draw on; of two that have one size it is said where the second one differs, and of each how it moves by itself and how it could. ' +
    'One letter is one colour in the whole answer, and may be another one in the next.',
  input: {
    type: 'object',
    additionalProperties: false,
    properties: {
      sheet: { type: 'string' },
      pictures: { type: 'array', items: { type: 'string' }, description: HOW_TO_NAME },
      words: {
        type: 'array',
        items: { type: 'string' },
        description:
          'As ["table", "counter"]: every tile with one of them in its name or among its words, with its number, ' +
          'on all sheets or on "sheet". Those in a frame are in the way.',
      },
      points: {
        ...POINTS_FIELD,
        description: `Only to try, with "people-child/standing". ${POINTS_FIELD.description}`,
      },
    },
  },

  async run(input, bench) {
    const asked = new Asked(input, ['sheet', 'pictures', 'words', 'points'])
    const names = asked.texts('pictures')
    const words = asked.texts('words')
    if (names && words) asked.refuse('words', 'looks for pictures, and "pictures" names them: take one of the two')
    if (names) return ofPictures(bench, names, asked)
    if (asked.has('points')) asked.refuse('points', 'needs "pictures" to say of whom, as ["people-child/standing"]')
    const id = asked.text('sheet')
    if (words) return byWord(bench, words, asked, id)
    return id === undefined ? overview(bench) : ofSheet(bench, id)
  },
}

async function ofPictures(bench: Workbench, names: readonly string[], asked: Asked): Promise<Answer> {
  const found: NamedPicture[] = []
  for (const name of names) found.push(...(await picturesNamed(bench, name)))
  if (found.length === 0 || found.length > MOST) {
    throw new Refusal(`These are ${found.length} pictures. Ask for 1 to ${MOST} at once.`)
  }
  const tried = asked.has('points') ? withPointsTried(asked, found) : null
  const pictures = lettered(tried?.pictures ?? found)
  const [hero, ground] = [await bench.hero(), await bench.ground()]
  const isWalk = names.length === 1 && pictures.length === 12
  const threes = isWalk ? [0, 3, 6, 9].map((at) => pictures.slice(at, at + 3)) : [pictures]
  const text = [
    ...(tried ? [tried.says] : []),
    inWords(pictures, hero),
    ...(isWalk ? threes.map(walkWords) : []),
    ...(names.length === 2 && isSameSize(pictures) ? [differenceWords(pictures[0], pictures[1])] : []),
  ].join('\n\n')
  const sides = sidesOf(pictures)
  const moving = tried ? { words: [], pictures: [] } : movementOf(bench, found)
  const rows = [...threes.map((row) => row.map(({ drawing }) => drawing)), ...sideRows(sides)]
  const seen = [
    ...withGrid(pictures, bench.pictures),
    ...onGround(rows, { ground, hero }, bench.pictures),
    ...moving.pictures,
  ]
  return { text: [text, ...moving.words].join('\n\n'), pictures: together(seen, bench.pictures) }
}

/** How they move by themselves now, and what else they could do. A figure moves with its walk. */
function movementOf(bench: Workbench, found: readonly NamedPicture[]) {
  const all = found.flatMap(({ name, drawing, figure }) => {
    const [, spriteSetId, number] = /^(.+)#(\d+)$/.exec(name) ?? []
    const sheet = spriteSetId ? bench.store.resource?.spriteSets.get(spriteSetId) : undefined
    if (figure?.sheetId || sheet?.data.kind === 'character' || (!sheet && name.includes('/'))) return []
    const can = `What it can do: ${couldWords(pictureOf(drawing), spriteSetId)}.`
    if (!sheet) return [{ words: `${name} is no picture of a sheet yet. ${can}`, steps: null }]
    const place = { spriteSetId, spriteId: Number(number) }
    const now = movesNow(bench, name, wholePicture(sheet, place) ?? place)
    return now ? [{ words: `${name} ${chosenWords(now.now)}. ${can}`, steps: now.steps }] : []
  })
  if (all.length === 0) return { words: [], pictures: [] }
  const steps = all.flatMap((one) => one.steps ?? [])
  const isFew = steps.length <= MOST_WITH_STEPS
  const words = [
    'By itself ("moves" of build):',
    ...all.map((one) => one.words),
    ...(isFew ? steps.map(stepWords) : []),
    ...stripWords(steps, bench.pictures),
  ].join('\n')
  return { words: [words], pictures: strips(steps, bench.pictures) }
}

/** The pictures as if that was said of their figure, and how a person makes it so. */
function withPointsTried(asked: Asked, found: readonly NamedPicture[]) {
  const [first] = found
  if (!first.figure?.sheetId || found.some(({ figure }) => figure?.sheetId !== first.figure?.sheetId)) {
    asked.refuse(
      'points',
      'is for one figure of the game here, as "people-child/standing". On a paper they are set with draw',
    )
  }
  const before = sidesOf(found)
  const points = pointsAsked(asked, first.figure?.points, before)
  const pictures = found.map((picture) => ({ ...picture, figure: { ...picture.figure, points } }))
  const after = sidesOf(pictures)
  const hints = pointHints(after, asked.record('points') ?? {})
  return { pictures, says: [wayThere(asked, first.figure.sheetId, before, after), ...hints].join('\n') }
}

/** With the same letters in all of them, if there are enough letters for that. */
function lettered(pictures: readonly NamedPicture[]): readonly NamedPicture[] {
  try {
    const drawings = inOneLegend(pictures.map(({ drawing }) => drawing))
    return pictures.map((picture, i) => ({ ...picture, drawing: drawings[i] }))
  } catch (error) {
    if (error instanceof DrawingError && error.problem === DrawingProblem.TooManyColours) return pictures
    throw error
  }
}

function isSameSize(pictures: readonly NamedPicture[]): boolean {
  const [one, other] = pictures.map(({ drawing }) => sizeOf(drawing))
  return pictures.length === 2 && one.width === other.width && one.height === other.height
}

async function overview(bench: Workbench): Promise<Answer> {
  const sheets = await bench.sheets()
  const line = ({ id, data }: SheetOfGame) =>
    `${id} (${data.name}): ${data.kind === 'character' ? 'a figure' : 'pictures'} of ${data.spriteWidth}x${data.spriteHeight}, ` +
    `${data.sprites.length} of them${data.terrains?.length ? `, grounds ${data.terrains.map(({ name }) => name).join(', ')}` : ''}`
  const ramps = (await bench.ramps()).map(({ name, colours }) => `${name}: ${colours.join(' ')}`)
  return {
    text: [
      `${sheets.length} sheets:`,
      ...sheets.map(line),
      '',
      `Papers, not in the game: ${bench.papers.names().join(', ') || 'none'}.`,
      '',
      'Colours of the game, 1 dark to 5 light; "red 3" is one, "red" as a material takes the first four:',
      ...ramps,
    ].join('\n'),
  }
}

/** Which pictures of a figure are shown one after the other for what: `walk-up #1 #0 #2 #0`. */
const rolesOn = ({ characterAnimations = [] }: SheetOfGame['data']) =>
  `It is a figure: ${characterAnimations.map(({ id, frames }) => `${id} ${frames.map(({ spriteId }) => `#${spriteId}`).join(' ')}`).join(', ')}.`

/** `#583 Tree 1x2`, and `#40 House 3x4 with Door` where a tile at its foot has a name of its own. */
function pieceWords({ sprites, columns: across }: SheetOfGame['data'], piece: SheetPiece): string {
  const { name, parts } = namesInPiece(sprites, piece)
  const words = [`#${piece.row * across + piece.col}`, ...(name ? [name] : []), `${piece.columns}x${piece.rows}`]
  const inIt = [...new Set(parts.map((part) => part.name))]
  return `${words.join(' ')}${inIt.length > 0 ? ` with ${inIt.join(' and ')}` : ''}`
}

/** `Hut from 4x5 (#0), grows by 2 wider or 1 taller, with a door`. */
function buildingWords({ name, stamp, parts }: BuildingPaint, sheet: SheetOfGame['data']): string {
  const { plan } = stamp.building
  const colours = colourWords(parts)
  const { columns, rows } = smallestSize(plan)
  const piece = pictureOfBuilding(sheet, plan)
  const at = piece ? ` (#${piece.row * sheet.columns + piece.col})` : ''
  const wider = plan.wider?.length ?? 0
  const grows = [...(wider > 0 ? [`${wider} wider`] : []), ...(plan.taller?.length ? ['1 taller'] : [])]
  return `${name} from ${columns}x${rows}${at}${grows.length > 0 ? `, grows by ${grows.join(' or ')}` : ''}${hasDoor(plan) ? ', with a door' : ''}${colours && ` (${colours})`}`
}

/** Which of them move by themselves: `flows 8-15, 32-39; sways 161, 180`. */
function movingOn({ sprites }: SheetOfGame['data']): string[] {
  const ways = Map.groupBy(
    sprites.filter(({ moves }) => moves),
    ({ moves }) => movementWords(moves),
  )
  const told = [...ways].map(([words, some]) => `${words} ${numbersOf(some.map(({ id }) => id))}`)
  return told.length > 0 ? [`What moves by itself: ${told.join('; ')}.`] : []
}

async function sheetCalled(bench: Workbench, id: string): Promise<SheetOfGame> {
  const sheet = await bench.sheet(id)
  if (sheet) return sheet
  const ids = [...(bench.store.resource?.spriteSets.keys() ?? [])].join(', ')
  throw new Refusal(`There is no sheet "${id}". There are: ${ids}.`)
}

async function byWord(bench: Workbench, words: readonly string[], asked: Asked, id?: string): Promise<Answer> {
  if (words.length === 0 || words.some((word) => !/[\p{L}\p{N}]/u.test(word))) {
    asked.refuse('words', 'has to name what you look for, as ["table"]')
  }
  const sheets = id === undefined ? await bench.sheets() : [await sheetCalled(bench, id)]
  return picturesByWord(sheets, words, bench.pictures)
}

async function ofSheet(bench: Workbench, id: string): Promise<Answer> {
  const sheet = await sheetCalled(bench, id)
  const { data, picture } = sheet
  const set = bench.store.resource?.spriteSets.get(id)
  const buildings = set ? buildingsOf(set) : []
  const seen = coloursSeen(buildings, sheet)
  const pieces = (data.pieces ?? [])
    .filter((piece) => !picturesOfBuildings(data).has(piece))
    .map((piece) => pieceWords(data, piece))
  // Their tiles are no pictures of their own, and nothing is told twice.
  const sprites = data.sprites.filter(({ id: own }) => !pieceOfSprite(data, own) && !tilesBesidePictures(data).has(own))
  const small =
    sprites.length > 0 || pieces.length + buildings.length === 0 ? [whatIsOn({ id, data: { ...data, sprites } })] : []
  const size = `each ${data.spriteWidth}x${data.spriteHeight}`
  const text = [
    data.rows > 1
      ? `${id} (${data.name}), ${data.columns} pictures in a row, ${data.rows} rows, ${size}. Row 1 begins with #${data.columns}.`
      : `${id} (${data.name}), ${data.columns} pictures in one row, ${size}.`,
    ...(data.characterAnimations?.length ? [rolesOn(data)] : small),
    ...(buildings.length > 0
      ? [`Buildings, as big as their box in tiles: ${buildings.map((one) => buildingWords(one, data)).join('; ')}.`]
      : []),
    ...(seen ? [`How their colours look where the name does not say it: ${seen}.`] : []),
    ...(pieces.length > 0
      ? [`Large ones, by their first tile and with their size in tiles: ${pieces.join(', ')}.`]
      : []),
    ...movingOn(data),
  ].join('\n')
  if (bench.pictures === 'none') return { text }
  const longest = bench.pictures === 'small' ? 512 : 1024
  const scale = Math.max(1, Math.min(4, Math.floor(longest / Math.max(picture.width, picture.height))))
  return { text, pictures: [scaledUp(picture, scale)] }
}
