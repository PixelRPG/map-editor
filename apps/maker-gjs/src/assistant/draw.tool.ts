import {
  clearDrawing,
  type Colours,
  type Drawing,
  drawingOf,
  inOneLegend,
  pictureOf,
  scaledUp,
  type Picture,
  type Place,
  type Size,
  sizeOf,
  withLaidOn,
  withPicture,
} from '@pixelrpg/drawing'

import { Asked } from './asked.ts'
import { afterSteps, coloursNamed, sizeIn, STEP_KEYS } from './drawing-steps.ts'
import { isStanding, pointsAsked, POINTS_FIELD, sidesOf, withThings } from './hand-and-head.ts'
import { contrastWords, inWords, onGround, repeated, seamWords, type Seen, together, withGrid } from './looks.ts'
import { ONLY_VIEW, type Paper, type PaperState, type Views } from './papers.ts'
import { HOW_TO_NAME, pictureNamed, picturesNamed } from './picture-names.ts'
import { type Answer, Refusal, type Tool } from './tool.ts'
import type { Workbench } from './workbench.ts'

const VIEW = /^[a-z0-9-]+$/
const PAPER_KEYS = ['paper', 'revision', 'from', 'under', 'colours', 'views', 'points', 'undo', 'repeated', 'on_map']

const shapeWords = 'as "oval row 2-17 column 7-23", "box …", "polygon row 1 column 8 to row 14 column 2 to …", "line …"'
const STEPS = {
  size: {
    type: 'string',
    description:
      'Of a new picture, as "32x48". Without it as large as its rows, if those fill whole tiles, else one tile.',
  },
  rows: {
    type: 'array',
    items: { type: 'string' },
    description:
      'The whole picture, a letter for each pixel, "." for clear. A blank after every 8 letters helps to count and means nothing: "..oooo.. ..oooo.."',
  },
  left_half: {
    type: 'array',
    items: { type: 'string' },
    description: 'Only the left half; the right one is mirrored.',
  },
  shapes: {
    type: 'array',
    items: { type: 'object' },
    description:
      `For large things, painted one after the other, ${shapeWords}. ` +
      '{"material":"green","clumps":[…]} for a tree or a bush, "body" for one form with light and shade, ' +
      '"flat" without shade, {"colour":"red 3","fill":[…]}, {"shadow":"oval …"} last. ' +
      'A material is a ramp of the game or 4 colours from dark to light.',
  },
  block: { type: 'object', description: '{"at":"row 3 column 4","rows":[…],"clear":"wipes" or "keeps"}' },
  set_rows: { type: 'object', description: 'Single rows anew, by number: {"7":"..oppwop ppowpso."}' },
  dots: {
    type: 'object',
    description: 'Single pixels by letter: {"w":"row 5 column 3-6 9"}, or a list of such places. "." clears them.',
  },
  swap: { type: 'object', description: 'Letters by other letters: {"r":"b"}' },
  copy: { type: 'object', description: '{"from":"garden:Tree","area":"row 0-7 column 0-7","at":"row 3 column 4"}' },
  mirror: { type: 'string', enum: ['sideways', 'upside-down'] },
  turn: { type: 'integer', description: 'Quarters, clockwise.' },
  move: { type: 'object', description: '{"right":1,"down":-2,"wraps":true}' },
}

/** One step on a paper, shown at once. */
export const drawTool: Tool = {
  name: 'draw',
  isReading: true,
  description:
    'Draw on a paper: a draft that is not in the game yet. A new name begins a new one. Each call is one step, done in the ' +
    'order of the fields, and answers with the result in letters and with what may be wrong. Then change it in small ' +
    'steps: set_rows, dots. Several views of one thing go in one call under "views". Keep it with keep_picture.',
  input: {
    type: 'object',
    required: ['paper'],
    additionalProperties: false,
    properties: {
      paper: { type: 'string', description: 'A name, as "blue-hat".' },
      revision: { type: 'integer', description: 'The one you saw last. Refused if somebody drew since.' },
      from: { type: 'string', description: `Begin with this picture: ${HOW_TO_NAME}.` },
      under: {
        type: 'string',
        description:
          'Lies under the paper to draw on, as clothes on a figure: "people-child" or a paper. "" takes it away.',
      },
      colours: {
        type: 'object',
        description:
          'Which colour a letter is, the same in all views: {"o":"#27305e","r":"red 3"}. "red 3" is a shade of the game, ' +
          '1 dark to 5 light. A letter that is there gets a new colour everywhere.',
      },
      views: {
        type: 'object',
        description:
          'The fields below for each view: {"down":{"rows":[…]},"left":{…}}. Names as you like; down, up, left for a figure. ' +
          'One may begin with a picture: {"carry-up":{"from":"people-child#12"}}.',
      },
      ...STEPS,
      points: POINTS_FIELD,
      undo: { type: 'integer', description: 'Take back so many steps, and nothing else.' },
      repeated: { type: 'boolean', description: 'Look at it as a ground, side by side with itself.' },
      on_map: { type: 'array', description: 'Look at it on a map: ["village", column, row] of the tile it stands on.' },
    },
  },

  async run(input, bench) {
    const asked = new Asked(input, [...PAPER_KEYS, ...STEP_KEYS])
    const name = asked.neededText('paper')
    const last = bench.papers.find(name)
    checkRevision(asked, last)
    const undo = asked.number('undo')
    if (undo !== undefined) {
      if (!last) return asked.refuse('undo', `has nothing to take back: there is no paper "${name}"`)
      const paper = bench.papers.back(last, undo)
      return answerFor(bench, paper, { names: Object.keys(paper.views), before: last.views }, asked)
    }
    const { views, points: known, ...changed } = await drawn(bench, asked, last)
    const under = asked.text('under') ?? last?.under
    const points = asked.has('points') ? setPoints(asked, { name, views, under }, known) : known
    const next = { name, kind: last?.kind ?? ('picture' as const), views, points, ...(under ? { under } : {}) }
    const paper = bench.papers.next(next, last)
    // Before it is stored: what cannot be shown is not kept.
    const answer = await answerFor(bench, paper, changed, asked)
    bench.papers.put(paper)
    return answer
  },
}

function checkRevision(asked: Asked, last: Paper | null): void {
  const saw = asked.number('revision')
  if (saw === undefined || saw === (last?.revision ?? 0)) return
  asked.refuse(
    'revision',
    `is ${saw}, but the paper is at ${last?.revision ?? 0}: somebody drew since. Look at it first`,
  )
}

/** Where the hand and the head of the figure on it are from now on. */
function setPoints(
  asked: Asked,
  { name, views, under }: Pick<Paper, 'name' | 'views' | 'under'>,
  known: PaperState['points'],
) {
  if (under) asked.refuse('points', `is for the figure itself, and this paper lies on ${under}`)
  const pictures = Object.entries(views).map(([view, drawing]) => ({ name: `${name}/${view}`, drawing }))
  return pointsAsked(asked, known, sidesOf(pictures))
}

/** What a step changed: the views it drew on, and how they were. */
interface Changed {
  readonly names: readonly string[]
  readonly before: Views
}

async function drawn(bench: Workbench, asked: Asked, last: Paper | null): Promise<Changed & PaperState> {
  const { views: before, points } = await beginning(bench, asked, last)
  const ramps = await bench.ramps()
  const around = {
    ramps,
    size: sizeIn(asked) ?? sizeOf(Object.values(before)[0] ?? pictureless(bench.tile())),
    pictureOf: async (name: string) => (await pictureNamed(bench, name)).drawing,
  }
  // One letter is one colour in all views, so each begins with what the one before it added.
  let colours: Colours = { ...Object.values(before)[0]?.colours, ...coloursNamed(asked, ramps) }
  const drawnOn: Record<string, Drawing> = {}
  for (const [view, steps] of stepsAsked(asked, Object.keys(before))) {
    const start = steps.has('from') ? await begunFrom(bench, steps, before[view], colours) : (before[view] ?? null)
    drawnOn[view] = await afterSteps(start, steps, colours, around)
    colours = drawnOn[view].colours
  }
  const views = Object.entries({ ...before, ...drawnOn }).map(([view, { rows }]) => [view, { rows, colours }])
  // New colours alone change every view.
  const isDrawnOn = Object.keys(drawnOn).length > 0 && !asked.has('colours')
  const all = views.map(nameOfView)
  // Where hand and head are is asked of a figure that stands.
  const areOnlyPoints = asked.has('points') && !asked.has('colours') && !asked.has('from')
  const names = isDrawnOn ? Object.keys(drawnOn) : areOnlyPoints ? all.filter(isStanding) : all
  return { views: Object.fromEntries(views) as Views, points, names, before }
}

/** A new view that begins with a picture of the game or of a paper, in the letters the other views have. */
async function begunFrom(
  bench: Workbench,
  steps: Asked,
  there: Drawing | undefined,
  colours: Colours,
): Promise<Drawing> {
  if (there) steps.refuse('from', 'begins a new view, and this one is there. Take another name, or "copy"')
  const { drawing } = await pictureNamed(bench, steps.neededText('from'))
  return withPicture(clearDrawing(sizeOf(drawing), colours), { row: 0, column: 0 }, drawing)
}

const nameOfView = ([view]: readonly unknown[]) => String(view)

/** The steps for each view. Those that stand by themselves are for the only view there is. */
function stepsAsked(asked: Asked, there: readonly string[]): [view: string, steps: Asked][] {
  const own = STEP_KEYS.filter((key) => asked.has(key))
  if (asked.has('views')) {
    const [misplaced] = own.filter((key) => key !== 'size')
    if (misplaced) asked.refuse(misplaced, 'stands beside "views". Write it inside of the view it is meant for')
    const views = Object.entries(asked.value('views') ?? {})
    if (views.length === 0) asked.refuse('views', 'has to name views, as {"down":{"rows":[…]}}')
    return views.map(([view, fields]) => {
      if (!VIEW.test(view)) asked.refuse(`views.${view}`, 'is no name for a view: take small letters, digits and "-"')
      if (fields && Object.hasOwn(fields, 'colours')) {
        asked.refuse(
          `views.${view}.colours`,
          'is in the wrong place: a letter is the same colour in all views. Write colours beside "views"',
        )
      }
      return [view, new Asked(fields, [...STEP_KEYS, 'from'], `views.${view}`)]
    })
  }
  const [only = ONLY_VIEW, ...others] = there
  if (others.length > 0 && own.length > 0) {
    throw new Refusal(
      `"${asked.text('paper')}" has the views ${there.join(', ')}. Say which: {"views":{"${only}":{…}}}.`,
    )
  }
  return others.length > 0 ? [] : [[only, asked.only(STEP_KEYS)]]
}

const pictureless = ({ width, height }: Size): Drawing => ({
  rows: new Array<string>(height).fill('.'.repeat(width)),
  colours: {},
})

/** What a paper is before this step. */
async function beginning(bench: Workbench, asked: Asked, last: Paper | null): Promise<PaperState> {
  const from = asked.text('from')
  if (from === undefined) return last ?? { views: {} }
  if (last) asked.refuse('from', `begins a new paper, but "${last.name}" is there. Take another name, or "copy"`)
  const pictures = await picturesNamed(bench, from)
  if (pictures.length === 1) return { views: { [ONLY_VIEW]: pictures[0].drawing } }
  const drawings = inOneLegend(pictures.map(({ drawing }) => drawing))
  const viewOf = (name: string) => name.slice(name.lastIndexOf('/') + 1).replace('#', 'step-')
  const views = Object.fromEntries(pictures.map(({ name }, i) => [viewOf(name), drawings[i]]))
  return { views, points: pictures[0].figure?.points }
}

/** What one sees of the views that were drawn on. */
async function answerFor(bench: Workbench, paper: Paper, { names, before }: Changed, asked: Asked): Promise<Answer> {
  const views = await Promise.all(names.map((view) => seen(bench, paper, view, before[view])))
  const [hero, ground] = [await bench.hero(), await bench.ground()]
  const dressed = views.map(({ drawing, under }) => (under ? onTopOf(under, drawing) : drawing))
  const isRepeated = asked.flag('repeated')
  const sides = asked.has('points') ? sidesOf(views) : []
  const place = asked.has('on_map') ? await onMap(bench, dressed, asked) : null
  const text = [
    `Paper "${paper.name}", revision ${paper.revision}, not in the game yet.`,
    '',
    inWords(views, hero),
    '',
    contrastWords(dressed[0], drawingOf(ground)),
    ...(isRepeated ? views.map(seamWords) : []),
    ...(place ? [place.text] : []),
  ].join('\n')
  if (bench.pictures === 'none') return { text }
  const pictures = [
    ...withGrid(views, bench.pictures),
    ...onGround([dressed, ...(sides.length > 0 ? [sides.map(withThings)] : [])], { ground, hero }, bench.pictures),
    ...(isRepeated ? repeated(views[0].drawing, bench.pictures) : []),
    ...(place ? [place.picture] : []),
  ]
  return { text, pictures: together(pictures, bench.pictures) }
}

const onTopOf = (under: Drawing, drawing: Drawing): Drawing =>
  drawingOf(withLaidOn(pictureOf(under), [{ place: { row: 0, column: 0 } as Place, picture: pictureOf(drawing) }]))

async function seen(bench: Workbench, paper: Paper, view: string, before?: Drawing): Promise<Seen> {
  const { name, views, under, points } = paper
  const drawing = views[view]
  const own = {
    name: view === ONLY_VIEW ? name : `${name}/${view}`,
    drawing,
    before: before ?? null,
    figure: { points },
  }
  if (!under) return own
  // A figure or a paper with the same views has the right one for each.
  const [first] = await picturesNamed(bench, `${under}/${view}`).catch(() => picturesNamed(bench, under))
  const [, below] = inOneLegend([drawing, first.drawing])
  return { ...own, under: below, figure: first.figure }
}

const AROUND = { columns: 12, rows: 9 }

/** The pictures on a map of the game, side by side from that tile on, the lowest row of each on the ground of its tile. */
async function onMap(
  bench: Workbench,
  drawings: readonly Drawing[],
  asked: Asked,
): Promise<{ text: string; picture: Picture }> {
  const [map, column, row] = asked.list('on_map') ?? []
  if (typeof map !== 'string' || !Number.isInteger(column) || !Number.isInteger(row)) {
    return asked.refuse('on_map', 'has to be a map, a column and a row, as ["village", 8, 9]')
  }
  return bench.onStage(async (stage) => {
    await stage.begin({ map })
    const tile = bench.tile()
    const whole = stage.tell().area
    const from = (at: number, room: number, all: number) => Math.max(0, Math.min(at - Math.floor(room / 2), all - room))
    const area = {
      x: from(Number(column), AROUND.columns, whole.columns),
      y: from(Number(row), AROUND.rows, whole.rows),
      columns: Math.min(AROUND.columns, whole.columns),
      rows: Math.min(AROUND.rows, whole.rows),
    }
    const held = drawings.map((drawing, i) => {
      const { data: pixels, ...size } = pictureOf(drawing)
      const right = Number(column) + i * Math.ceil(size.width / tile.width)
      const x = right * tile.width + Math.floor((tile.width - size.width) / 2)
      return { ...size, pixels: Uint8Array.from(pixels), x, y: (Number(row) + 1) * tile.height - size.height }
    })
    const { pixels: data, ...size } = stage.look(area, held)
    const beside = stage
      .tell(area)
      .things.filter(({ x, y }) => Math.abs(x - Number(column)) < 4 && Math.abs(y - Number(row)) < 4)
      .map(({ name, x, y }) => `${name} at ${x},${y}`)
    const text = `On ${map} at ${column},${row}. Near it: ${beside.join(', ') || 'nothing but the ground'}.`
    return { text, picture: scaledUp({ data, ...size }, bench.pictures === 'small' ? 2 : 4) }
  })
}
