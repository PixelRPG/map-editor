import { cutOut, type Drawing, groundSheet, seamRemarks, sizeOf, STEPS, WAYS, walkSheet } from '@pixelrpg/drawing'

import { Asked } from './asked.ts'
import { hintsOf, inWords, onGround, repeated, together, walkWords } from './looks.ts'
import type { Paper, Views } from './papers.ts'
import { type Answer, Refusal, type Tool } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** The names somebody may give the three sides of a figure. */
const SIDES = { up: ['up', 'back'], down: ['down', 'front'], left: ['left', 'side'] } as const

/** Many pictures out of a few drawn ones. */
export const makeSetTool: Tool = {
  name: 'make_set',
  isReading: true,
  description:
    'Makes many pictures of a few, on a paper of its own, as a draft to touch up with draw. "walk": the 12 steps of a ' +
    'figure from the views down, up and left of a paper, feet in the lowest row and row 0 free. "ground": all 47 pieces ' +
    'of a ground from the views inside (one tile that fits to itself) and patch (two by two tiles with its edge around).',
  input: {
    type: 'object',
    required: ['kind', 'paper', 'name'],
    additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: ['walk', 'ground'] },
      paper: { type: 'string', description: 'The paper with the views.' },
      name: { type: 'string', description: 'Of the new paper, as "cat-walk".' },
      legs: { type: 'integer', description: 'For a walk: how many rows from below are legs. 1 for feet only.' },
    },
  },

  async run(input, bench) {
    const asked = new Asked(input, ['kind', 'paper', 'name', 'legs'])
    const kind = asked.oneOf('kind', ['walk', 'ground']) ?? asked.refuse('kind', 'is missing: "walk" or "ground"')
    const from = asked.neededText('paper')
    const paper = bench.papers.find(from) ?? asked.refuse('paper', `is "${from}", and there is no such paper`)
    const name = asked.neededText('name')
    const last = bench.papers.find(name)
    if (last && last.kind !== kind) asked.refuse('name', `is "${name}", a paper with something else. Take another one`)
    const views = kind === 'walk' ? walkOf(paper, asked.number('legs') ?? 1) : groundOf(paper)
    // Standing is as it was drawn, so what was said of hand and head still holds.
    const points = kind === 'walk' ? paper.points : undefined
    return answerForSet(bench, bench.papers.put(bench.papers.next({ name, kind, views, points }, last)))
  },
}

function walkOf(paper: Paper, legs: number): Views {
  const side = (way: keyof typeof SIDES) => {
    const view = SIDES[way].find((name) => paper.views[name])
    if (view) return paper.views[view]
    const names = Object.keys(paper.views).join(', ')
    throw new Refusal(`A walk needs the views down, up and left. "${paper.name}" has ${names}; "${way}" is missing.`)
  }
  const down = side('down')
  const { width, height } = sizeOf(down)
  const right = paper.views.right
  const sheet = walkSheet({ up: side('up'), down, left: side('left'), ...(right ? { right } : {}) }, legs)
  const steps = WAYS.flatMap((way, i) =>
    Array.from({ length: STEPS }, (_, step): [string, Drawing] => {
      return [`${way}-${step}`, cutOut(sheet, { row: 0, column: (i * STEPS + step) * width, width, height })]
    }),
  )
  return Object.fromEntries(steps)
}

function groundOf(paper: Paper): Views {
  const { patch, inside } = paper.views
  if (patch && inside) return { pieces: groundSheet(patch, inside), inside }
  const names = Object.keys(paper.views).join(', ')
  throw new Refusal(`A ground needs the views inside and patch. "${paper.name}" has ${names}.`)
}

async function answerForSet(bench: Workbench, paper: Paper): Promise<Answer> {
  const [hero, ground] = [await bench.hero(), await bench.ground()]
  const head = `Paper "${paper.name}", revision ${paper.revision}, not in the game yet.`
  if (paper.kind === 'ground') {
    const { pieces, inside } = paper.views
    const seam = hintsOf(seamRemarks(inside))[0] ?? 'The inside fits to itself.'
    const text = [head, `47 pieces on ${pieces.rows[0].length}x${pieces.rows.length} pixels. ${seam}`, KEEP].join('\n')
    const seen = [...onGround([[pieces]], { ground, hero: null }, bench.pictures), ...repeated(inside, bench.pictures)]
    return { text, pictures: together(seen, bench.pictures) }
  }
  const ways = WAYS.map((way) =>
    Array.from({ length: STEPS }, (_, step) => ({
      name: `${paper.name}/${way}-${step}`,
      drawing: paper.views[`${way}-${step}`],
    })),
  )
  const text = [head, inWords(ways.flat(), hero), ...ways.map(walkWords), KEEP].join('\n\n')
  // In the order in which one sees them: one foot, standing, the other foot.
  const rows = ways.map(([standing, one, other]) => [one, standing, other].map(({ drawing }) => drawing))
  return { text, pictures: together(onGround(rows, { ground, hero }, bench.pictures), bench.pictures) }
}

const KEEP = 'Touch single ones up with draw, or keep all of them with keep_picture.'
