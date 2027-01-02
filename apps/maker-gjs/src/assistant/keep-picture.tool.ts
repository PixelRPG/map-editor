import GLib from '@girs/glib-2.0'
import { CLEAR, pictureOf, sizeOf, WAYS } from '@pixelrpg/drawing'
import { defaultTerrainLayout, type SpriteSetData, TerrainPreset, terrainTilesForPreset } from '@pixelrpg/engine'
import { pngOf, textureOf } from '@pixelrpg/gjs/drawing-picture'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'

import { creditAi } from '../services/credits-edit.ts'
import { figureSheet, type SheetLook } from '../services/figure-sheet.ts'
import { keepDrawings } from '../services/own-drawings.ts'
import { Asked } from './asked.ts'
import { ifTaken } from './if-taken.ts'
import { figureStepBack, keptForFigure } from './keep-for-figure.ts'
import { drawnBack, keptInstead } from './keep-instead.ts'
import { keptPoints } from './keep-points.ts'
import { keptSteps, stepsBack } from './keep-steps.ts'
import { cannotStore, isOfTiles, type Kept, keptAsPiece, largeStepBack, sheetFor } from './keep-large.ts'
import type { Paper } from './papers.ts'
import { ALL_PROPOSALS, allAnswers, answerTo, proposed, withdrawn } from './propose.ts'
import { ON_MAP_WORDS } from './tile-on-map.ts'
import { Refusal, type Tool } from './tool.ts'
import type { Workbench } from './workbench.ts'

const KEYS = [
  ...['paper', 'name', 'figure', 'points', 'instead_of', 'propose_for', 'why', 'sheet', 'solid', 'grows'],
  ...['steps_of', 'ms', 'undo', 'proposal', 'withdraw', 'on_map'],
]

/** Puts what is on a paper into the game. */
export const keepPictureTool: Tool = {
  name: 'keep_picture',
  isReading: false,
  description:
    'Put a paper into the game as new pictures. A walk becomes a figure one can choose for a person, a ground a brush for ' +
    'maps, a picture of several tiles one that is painted as a whole, or with "grows" a building or a fence of any size. With "figure" a figure of the game gets more ' +
    'pictures, as raised arms (make_set "carry"), or its hand and head are put right. With "instead_of" it takes the place of a picture there is; with ' +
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
      points: {
        type: 'object',
        description:
          'With "figure" and no paper: where it holds things and wears a hat, at once, as "points" of draw: ' +
          '{"down": {"hand": "row 11 column 3"}}. Sides that are not named stay. look_at_pictures tries it first.',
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
      steps_of: {
        type: 'string',
        description:
          'A picture of the game, "village#228", that moves by itself from now on: the views "1" to "7" of the paper are its steps, ' +
          'as large as it is. It itself is step 0 and not on the paper. Steps a person drew stay.',
      },
      ms: {
        type: ['number', 'array'],
        description:
          'Beside "steps_of": how long each step stays, 400, or one for each from step 0 on, [600, 600]. 200 or more for what flashes.',
      },
      undo: { type: 'string', description: 'Take back a call by the name it answered with, "k1". Alone.' },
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
      grows: {
        type: 'object',
        additionalProperties: false,
        description:
          'The paper is the smallest size, with each column and row of tiles once. These repeat, counted from 0: ' +
          '{"wider": "column 1-2", "taller": "row 2", "door": "column 3 row 4"}. Each time, the columns come in together ' +
          '("column 1 3": one on each side of a door), the rows one by one. The door is drawn there and can be led on. ' +
          '"windows": {"paper": "pane", "row": "row 2"} lays a paper of one tile, clear around the window, into every second ' +
          'column of a row. "colours": {"roof": {"red": {}, "blue": {"r": "blue 2", "s": "blue 3"}}}: what letters of the paper ' +
          'are in another colour; {} names the one that is drawn. It is painted as "Hut, blue roof".',
        properties: {
          ...{ wider: { type: 'string' }, taller: { type: 'string' }, door: { type: 'string' } },
          ...{ windows: { type: 'object' }, colours: { type: 'object' } },
        },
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
      if ('to' in step) return bench.game.change(() => largeStepBack(bench, step, undo))
      if ('moves' in step) return bench.game.change(async () => stepsBack(bench, step, undo))
      return bench.game.change(async () => drawnBack(bench, step, undo))
    }
    if (asked.has('points')) {
      const other = asked.written().find((key) => key !== 'points' && key !== 'figure')
      if (other) asked.refuse(other, 'does not go with "points": that is a call of its own, with "figure" alone')
      return keptPoints(bench, asked.neededText('figure'), asked)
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
    const moving = asked.text('steps_of')
    if (moving !== undefined) {
      const other = asked.written().find((key) => !['paper', 'steps_of', 'ms'].includes(key))
      if (other) asked.refuse(other, 'does not go with "steps_of": the picture itself stays as it is')
      return keptSteps(bench, paper, moving, asked)
    }
    if (asked.has('ms')) asked.refuse('ms', 'goes with "steps_of" only')
    const figure = asked.text('figure')
    if (figure !== undefined) {
      const other = ['name', 'instead_of', 'sheet', 'solid', 'grows'].find((key) => asked.has(key))
      if (other) asked.refuse(other, 'does not go with "figure": the pictures belong to the figure then')
      return keptForFigure(bench, paper, figure)
    }
    const old = asked.text('instead_of')
    if (old !== undefined) {
      const other = ['name', 'sheet', 'solid', 'grows'].find((key) => asked.has(key))
      if (other) asked.refuse(other, 'does not go with "instead_of": all but the picture stays as it is')
      return keptInstead(bench, paper, old)
    }
    if (paper.kind === 'carry') asked.refuse('figure', 'is missing: whose raised arms these are, as "people-child"')
    const name = asked.neededText('name').trim() || asked.refuse('name', 'is empty')
    const isSet = paper.kind !== 'picture'
    if (isSet && asked.has('sheet')) asked.refuse('sheet', 'does not go with this paper: it gets a sheet of its own')
    const isLarge = isOfTiles(paper, bench)
    if (asked.has('grows') && !isLarge) {
      const { width, height } = bench.tile()
      asked.refuse('grows', `is for one picture of several whole tiles of ${width}x${height}, and "${from}" is none`)
    }
    const keep = isSet ? keptAsSheet : isLarge ? keptAsPiece : keptOnSheet
    const before = sheetCount(bench)
    const { text, sheet, after, ...more } = await keep(bench, paper, name, asked)
    const hint = sheetCount(bench) > before && comesAlong(bench) ? NEEDS_A_PACK : ''
    return { ...more, text: text + creditWords(bench, sheet) + hint + (after ? `\n${after}` : '') }
  },
}

/** Says in the credits of the game that a model drew it, once. */
function creditWords({ store }: Workbench, sheet: string): string {
  if (!creditAi(store, store.resource?.spriteSets.get(sheet)?.data, uiLanguage())) return ''
  return ' The credits of the game say from now on that pictures are drawn with an AI, and no licence: none is written down.'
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

const cellsOf = (count: number, columns: number) =>
  Array.from({ length: count }, (_, id) => ({ id, col: id % columns, row: Math.floor(id / columns) }))
