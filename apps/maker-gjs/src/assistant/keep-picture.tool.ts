import GLib from '@girs/glib-2.0'
import { CLEAR, pictureOf, type Size, sizeOf, tilesOfPicture, WAYS } from '@pixelrpg/drawing'
import {
  defaultTerrainLayout,
  type SpriteSetData,
  TerrainPreset,
  terrainTilesForPreset,
  usualAbove,
} from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'

import { creditAi } from '../services/credits-edit.ts'
import { figureSheet, type SheetLook } from '../services/figure-sheet.ts'
import { keepDrawings } from '../services/own-drawings.ts'
import { keepPiece } from '../services/own-pieces.ts'
import { Asked } from './asked.ts'
import { ifTaken } from './if-taken.ts'
import { solidTiles } from './solid-tiles.ts'
import { figureStepBack, keptForFigure } from './keep-for-figure.ts'
import { drawnBack, keptInstead } from './keep-instead.ts'
import type { Paper } from './papers.ts'
import { ALL_PROPOSALS, allAnswers, answerTo, proposed, withdrawn } from './propose.ts'
import { ON_MAP_WORDS } from './tile-on-map.ts'
import { type Answer, Refusal, type Tool } from './tool.ts'
import type { Workbench } from './workbench.ts'

const KEYS = [
  ...['paper', 'name', 'figure', 'instead_of', 'propose_for', 'why', 'sheet', 'solid', 'undo'],
  ...['proposal', 'withdraw', 'on_map'],
]

/** Puts what is on a paper into the game. */
export const keepPictureTool: Tool = {
  name: 'keep_picture',
  isReading: false,
  description:
    'Put a paper into the game as new pictures. A walk becomes a figure one can choose for a person, a ground a brush for ' +
    'maps, a picture of several tiles one that is painted as a whole. With "figure" a figure of the game gets more ' +
    'pictures, as raised arms (make_set "carry"). With "instead_of" it takes the place of a picture there is; with ' +
    '"propose_for" the person sees it beside that picture and decides, also while the game is open. Nothing else changes one.',
  input: {
    type: 'object',
    additionalProperties: false,
    properties: {
      paper: { type: 'string' },
      name: { type: 'string', description: 'What people read: "Snowy fir". Not with "figure" or "instead_of".' },
      figure: {
        type: 'string',
        description:
          'A figure of the game, as "people-child", that gets the pictures. Each view says what it shows: "carry-down" ' +
          'with a thing in the hands, "carry-walk-down-1" a step of it.',
      },
      instead_of: {
        type: 'string',
        description:
          'A picture of a sheet, "garden#188" or "garden:Sign": the paper takes its place everywhere one sees it. As large as that one.',
      },
      propose_for: {
        type: 'string',
        description:
          'As "instead_of", but only proposed: answers with a name, "p1". A newer one for the same picture takes its place. ' +
          'Also a whole figure, "people-child": the views are called down, left, right, up, and "down-1", "down-2" for steps. ' +
          'Steps without a view go along with their side. Or what an item looks like when worn, by its id, "mushroom-hat": ' +
          'for the figure the paper lies on ("under": "people-child"), with the views down, left, up; it may have nothing there yet.',
      },
      why: { type: 'string', description: 'Beside "propose_for": one line the person reads, in their language.' },
      proposal: {
        type: 'string',
        description:
          '"p1": what the person did with it, and what they would like to be different. "all": of each there is.',
      },
      on_map: {
        type: 'array',
        description:
          `Beside "proposal": ${ON_MAP_WORDS}, that part of the map as it is and as if it was taken, side by side. ` +
          'Nothing changes.',
      },
      withdraw: { type: 'boolean', description: 'Beside "proposal": it is not shown any more.' },
      undo: { type: 'string', description: 'Take back a call with "figure" or "instead_of" by its name, "k1". Alone.' },
      sheet: {
        type: 'string',
        description:
          'A sheet that is there, with tiles of this size. Without it a picture goes to the sheet of all drawings, ' +
          'and one of several tiles to that of the large ones.',
      },
      solid: {
        type: ['boolean', 'string'],
        description:
          'Whether it is in the way, as a post or a wall. Of a tall picture only the lower tiles are; one walks behind the ' +
          'rest. For some of its tiles only, as the pillars of an arch, say which, counted from 0: "row 2 column 0 3".',
      },
    },
  },

  onlyReads: (input) => typeof input === 'object' && input !== null && ('propose_for' in input || 'proposal' in input),

  isForFigure: (input) => typeof input === 'object' && input !== null && ('figure' in input || 'undo' in input),

  async run(input, bench) {
    const asked = new Asked(input, KEYS)
    const proposal = asked.text('proposal')
    if (proposal !== undefined) {
      const other = asked.written().find((key) => !['proposal', 'withdraw', 'on_map'].includes(key))
      if (other) asked.refuse(other, 'does not go with "proposal"')
      if (proposal === ALL_PROPOSALS) {
        const only = asked.written().find((key) => key !== 'proposal')
        if (only) asked.refuse(only, 'is for one proposal, "p1"')
        return allAnswers(bench)
      }
      if (asked.flag('withdraw')) {
        if (asked.has('on_map')) asked.refuse('on_map', 'does not go with "withdraw"')
        return withdrawn(bench, proposal)
      }
      return asked.has('on_map') ? ifTaken(bench, proposal, asked) : answerTo(bench, proposal)
    }
    if (asked.has('on_map')) asked.refuse('on_map', 'needs "proposal", "p1". For a paper it is a field of draw')
    if (asked.has('withdraw')) asked.refuse('withdraw', 'needs "proposal" to say which one, "p1"')
    const undo = asked.text('undo')
    if (undo !== undefined) {
      if (asked.written().length > 1) asked.refuse('undo', 'stands alone')
      const step = bench.kept.find(undo)
      if ('back' in step) return figureStepBack(bench, step, undo)
      return bench.game.change(async () => drawnBack(bench, step, undo))
    }
    const from = asked.neededText('paper')
    const paper = bench.papers.find(from) ?? asked.refuse('paper', `is "${from}", and there is no such paper`)
    const picture = asked.text('propose_for')
    if (picture !== undefined) {
      const other = asked.written().find((key) => !['paper', 'propose_for', 'why'].includes(key))
      if (other) asked.refuse(other, 'does not go with "propose_for": all but the picture stays as it is')
      return proposed(bench, paper, picture, asked)
    }
    if (asked.has('why')) asked.refuse('why', 'goes with "propose_for" only')
    const figure = asked.text('figure')
    if (figure !== undefined) {
      const other = ['name', 'instead_of', 'sheet', 'solid'].find((key) => asked.has(key))
      if (other) asked.refuse(other, 'does not go with "figure": the pictures belong to the figure then')
      return keptForFigure(bench, paper, figure)
    }
    const old = asked.text('instead_of')
    if (old !== undefined) {
      const other = ['name', 'sheet', 'solid'].find((key) => asked.has(key))
      if (other) asked.refuse(other, 'does not go with "instead_of": all but the picture stays as it is')
      return keptInstead(bench, paper, old)
    }
    if (paper.kind === 'carry') asked.refuse('figure', 'is missing: whose raised arms these are, as "people-child"')
    const name = asked.neededText('name').trim() || asked.refuse('name', 'is empty')
    const isSet = paper.kind !== 'picture'
    if (isSet && asked.has('sheet')) asked.refuse('sheet', 'does not go with this paper: it gets a sheet of its own')
    const keep = isSet ? keptAsSheet : isOfTiles(paper, bench) ? keptAsPiece : keptOnSheet
    const before = sheetCount(bench)
    const { text, sheet, ...more } = await keep(bench, paper, name, asked)
    const hint = sheetCount(bench) > before && comesAlong(bench) ? NEEDS_A_PACK : ''
    return { ...more, text: text + creditWords(bench, sheet) + hint }
  },
}

/** Says in the credits of the game that a model drew it, once. */
function creditWords({ store }: Workbench, sheet: string): string {
  if (!creditAi(store, store.resource?.spriteSets.get(sheet)?.data, uiLanguage())) return ''
  return ' The credits of the game say from now on that pictures are drawn with an AI, and no licence: none is written down.'
}

interface Kept extends Answer {
  /** The sheet it is on. */
  readonly sheet: string
}

const NEEDS_A_PACK =
  ' This game comes along with the maker, so a new sheet needs a place in games/starter-packs.json, with names and a ' +
  'credit. "sheet" puts a picture on one that has all that.'

const sheetCount = ({ store }: Workbench): number => store.resource?.spriteSets.size ?? 0

/** Whether it is one of the games in the maker's own folder. */
function comesAlong({ game }: Workbench): boolean {
  const games = GLib.path_get_dirname(GLib.path_get_dirname(game.path))
  return GLib.file_test(`${games}/starter-packs.json`, GLib.FileTest.EXISTS)
}

/** Whether it is one picture that lies over several tiles. */
function isOfTiles({ views }: Paper, bench: Workbench): boolean {
  const [drawing, ...others] = Object.values(views)
  const [{ width, height }, tile] = [sizeOf(drawing), bench.tile()]
  return (
    others.length === 0 &&
    width % tile.width === 0 &&
    height % tile.height === 0 &&
    (width > tile.width || height > tile.height)
  )
}

/** A walk or a ground: the pictures of a whole sheet. */
async function keptAsSheet(bench: Workbench, paper: Paper, name: string, asked: Asked): Promise<Kept> {
  const isSolid = asked.flag('solid')
  const { picture, look, says } = paper.kind === 'walk' ? walkSheetOf(paper) : groundOf(paper, name)
  const isFigure = look.kind === 'character'
  if (isFigure && isSolid)
    asked.refuse('solid', 'is for things on a map. Whether one walks through a person is said there')
  const sprites = isFigure
    ? look.sprites
    : look.sprites.map((sprite) => ({ ...sprite, name, ...(isSolid ? { solid: true } : {}) }))
  const data: SpriteSetData = { version: '1.0.0', id: paper.name, name, ...look, sprites }
  const image = pngOf(textureOf(picture)) ?? cannotStore()
  const added = await bench.store.comingSheets.import({ data, sourcePath: '', image }, { isShown: true, quiet: true })
  if (!added) return cannotStore()
  return { sheet: added.id, text: `"${name}" is in the game: sheet ${added.id}. ${says}` }
}

/** As one that is painted as a whole, on the sheet somebody named or on that of all large drawings, as the maker does it. */
async function keptAsPiece(bench: Workbench, paper: Paper, name: string, asked: Asked): Promise<Kept> {
  const [drawing] = Object.values(paper.views)
  const [{ width, height }, tile] = [sizeOf(drawing), bench.tile()]
  const [columns, rows] = [width / tile.width, height / tile.height]
  const above = usualAbove(rows)
  const solid = solidTiles(asked, { columns, rows, above })
  const sheet = sheetFor(bench, tile, asked)
  if (sheet && sheet.columns < columns) {
    asked.refuse('sheet', `is "${sheet.id}" with ${sheet.columns} tiles in a row, and this picture has ${columns}`)
  }
  const tiles = tilesOfPicture(pictureOf(drawing), tile).map((one, i) => ({
    picture: one,
    // Who stands behind a tree is seen under its crown, so only the trunk is in the way.
    like: { name, ...(solid.has(i) ? { solid: true } : {}) },
  }))
  const { spriteSetId, spriteIds } = (await keepPiece(bench.store, { tiles, columns, above }, sheet)) ?? cannotStore()
  const behind = above
    ? ` Who goes behind it is hidden by its upper ${above === 1 ? 'row' : `${above} rows`} of tiles.`
    : ''
  const says = `One paints it on a map as a whole, ${columns}x${rows} tiles.${behind}`
  return { sheet: spriteSetId, text: `"${name}" is in the game, as ${spriteSetId}#${spriteIds[0]}. ${says}` }
}

function walkSheetOf({ views, points }: Paper) {
  const pictures = WAYS.flatMap((way) => [0, 1, 2].map((step) => pictureOf(views[`${way}-${step}`])))
  const { picture, look } = figureSheet(pictures)
  return { picture, look: { ...look, ...(points ? { points } : {}) }, says: 'A person can look like this now.' }
}

function groundOf({ views: { pieces } }: Paper, name: string) {
  const { width, height } = sizeOf(pieces)
  const grid = { columns: 8, rows: 6 }
  const layout = defaultTerrainLayout(TerrainPreset.Blob47, 0, 0)
  // The last cell of the sheet is always clear, so it says nothing about the edges.
  const isOverlay = pieces.rows.slice(0, -height / grid.rows).some((row) => row.includes(CLEAR))
  const look: SheetLook = {
    kind: 'tileset',
    ...{ spriteWidth: width / grid.columns, spriteHeight: height / grid.rows, ...grid },
    sprites: cellsOf(47, grid.columns),
    terrains: [
      {
        id: 'ground',
        name,
        tiles: terrainTilesForPreset(TerrainPreset.Blob47, layout.parts, grid),
        ...(isOverlay ? { overlay: true } : {}),
        layout,
      },
    ],
  }
  return { picture: pictureOf(pieces), look, says: 'It is a brush for maps: the edges find themselves.' }
}

/** Behind the other pictures of a sheet, one for each view. */
async function keptOnSheet(bench: Workbench, paper: Paper, name: string, asked: Asked): Promise<Kept> {
  const views = Object.entries(paper.views)
  const size = sizeOf(views[0][1])
  const other = views.find(
    ([, drawing]) => sizeOf(drawing).width !== size.width || sizeOf(drawing).height !== size.height,
  )
  if (other)
    throw new Refusal(`The view "${other[0]}" is not as large as "${views[0][0]}". One sheet has pictures of one size.`)
  const isSolid = asked.flag('solid')
  const drawings = views.map(([view, drawing]) => ({
    picture: pictureOf(drawing),
    name: views.length > 1 ? `${name} ${view}` : name,
    isSolid,
  }))
  const places = (await keepDrawings(bench.store, drawings, sheetFor(bench, size, asked))) ?? cannotStore()
  const kept = places.map(({ spriteSetId, spriteId }, i) => `"${drawings[i].name}" as ${spriteSetId}#${spriteId}`)
  const lost = paper.points ? ' Where its hand and head are is not kept: only a walk (make_set) becomes a figure.' : ''
  return { sheet: places[0].spriteSetId, text: `In the game now: ${kept.join(', ')}.${lost}` }
}

/** The sheet somebody named, `undefined` for the one of all drawings. */
function sheetFor(bench: Workbench, size: Size, asked: Asked): SpriteSetData | undefined {
  const id = asked.text('sheet')
  if (id === undefined) return undefined
  const data = bench.store.resource?.spriteSets.get(id)?.data
  if (!data) return asked.refuse('sheet', `is "${id}", and there is no such sheet. Leave it out for a new one`)
  if (data.kind === 'character') return asked.refuse('sheet', `is "${id}", a figure`)
  if (data.spriteWidth === size.width && data.spriteHeight === size.height) return data
  const [own, its] = [`${size.width}x${size.height}`, `${data.spriteWidth}x${data.spriteHeight}`]
  return asked.refuse('sheet', `is "${id}" with pictures of ${its}, and this one is ${own}`)
}

function cannotStore(): never {
  throw new Refusal('It could not be stored: the folder of the game cannot be written. The paper is still there.')
}

const cellsOf = (count: number, columns: number) =>
  Array.from({ length: count }, (_, id) => ({ id, col: id % columns, row: Math.floor(id / columns) }))
