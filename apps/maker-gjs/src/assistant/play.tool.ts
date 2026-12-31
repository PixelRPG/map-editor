import { contactSheet, type Picture } from '@pixelrpg/drawing'
import { type Stage, ThingRole } from '@pixelrpg/engine/stage'

import { Asked } from './asked.ts'
import { type Deed, DEED_WORDS, deedAsked } from './deeds.ts'
import { MOMENT_INPUT, MOMENT_KEYS, startAsked } from './moment-asked.ts'
import { placeRows, traceWords } from './place-words.ts'
import { type Played, Playing } from './playing.ts'
import { stateWords } from './run-news.ts'
import type { Tool } from './tool.ts'

/** One hero is led, so nobody else is there to be waited for. */
const START_KEYS = MOMENT_KEYS.filter((key) => key !== 'players')
const { players: _, ...START_INPUT } = MOMENT_INPUT
const MOST_DEEDS = 40
const MOST_LOOKS = 6
/** The screen of whoever plays; so many of them fit side by side on one sheet. */
const SCREEN = { width: 480, height: 360 }
const LOOKS_IN_A_ROW = 2
/** So many tiles to each side are told by a look. */
const AROUND = { columns: 11, rows: 7 }

/** A run of the game, deed by deed. */
export const playTool: Tool = {
  name: 'play',
  isReading: true,
  description:
    'Plays the game as a child would, one deed after the other, and tells after each what was said and what is ' +
    `different. Everything that is said is read at once. ${DEED_WORDS} The first deed that cannot be done ends it and ` +
    'says why. The game stays as it is. Where it ended is kept, as "m1": "from" goes on there, here and in look_at_place.',
  input: {
    type: 'object',
    additionalProperties: false,
    required: ['do'],
    properties: {
      do: { type: 'array', items: { type: 'string' }, description: '["talk Granny","choose 1","go kitchen"]' },
      ...START_INPUT,
    },
  },

  async run(input, bench) {
    const { data } = bench.store
    const asked = new Asked(input, [...START_KEYS, 'do'])
    const lines = asked.list('do') ?? asked.refuse('do', 'is missing. It is a list, as ["talk Granny","go kitchen"]')
    if (lines.length === 0 || lines.length > MOST_DEEDS)
      asked.refuse('do', `has to be 1 to ${MOST_DEEDS} deeds, not ${lines.length}`)
    const deeds = lines.map((line, i) => deedAsked(line, i + 1, data))
    if (deeds.filter(({ verb }) => verb === 'look').length > MOST_LOOKS)
      asked.refuse('do', `has to have at most ${MOST_LOOKS} "look"`)
    const start = startAsked(asked, bench)
    return bench.onStage(
      async (stage) => {
        await stage.begin(start)
        const began = stage.passedMs
        const playing = new Playing(stage, data, bench.store.mapDatas())
        const looks: Picture[] = []
        const text = [...told('0 it begins', await playing.begin()), ...(await playAll(playing, deeds, stage, looks))]
        const moment = bench.moments.keep(playing.moment)
        const isOpen = playing.choice !== null
        text.push(
          ...(playing.now ? [stateWords(playing.now, data)] : []),
          `${Math.round((stage.passedMs - began) / 1000)} s of play without the time to read. ` +
            `Kept as "${moment}"${isOpen ? ', from before what waits to be chosen: do that deed again' : ''}.`,
        )
        const isShown = bench.pictures !== 'none' && looks.length > 0
        return { text: text.join('\n'), ...(isShown ? { pictures: [sheetOf(looks)] } : {}) }
      },
      { screen: SCREEN },
    )
  },
}

async function playAll(playing: Playing, deeds: readonly Deed[], stage: Stage, looks: Picture[]): Promise<string[]> {
  const text: string[] = []
  for (const [i, deed] of deeds.entries()) {
    const played = await playing.do(deed)
    text.push(...told(`${i + 1} ${deed.line}`, played))
    if (deed.verb === 'look') {
      const { pixels, width, height } = stage.look()
      looks.push({ data: pixels, width, height })
      text.push(aroundHero(stage))
    }
    if (!played.stuck) continue
    const rest = deeds.slice(i + 1).map(({ line }) => line)
    if (rest.length > 0) text.push(`Not done any more: ${rest.join(', ')}.`)
    break
  }
  return text
}

const told = (title: string, { lines, stuck }: Played): string[] => [
  ...(lines.length > 0 || stuck || !title.startsWith('0') ? [title] : []),
  ...lines.map((line) => `  ${line}`),
  ...(stuck ? [`  STUCK: ${stuck}`] : []),
]

function aroundHero(stage: Stage): string {
  const { area, heroes } = stage.tell()
  const [hero] = heroes
  const [x, y] = [Math.max(area.x, hero.x - AROUND.columns), Math.max(area.y, hero.y - AROUND.rows)]
  const columns = Math.min(area.x + area.columns, hero.x + AROUND.columns + 1) - x
  const rows = Math.min(area.y + area.rows, hero.y + AROUND.rows + 1) - y
  const part = stage.tell({ x, y, columns, rows })
  const names = part.things
    .filter(({ letter, role }) => letter && role !== ThingRole.Start)
    .map(({ letter, name, x, y }) => `${letter} ${name} ${x},${y}`)
  const words = stage.words().map((text) => `"${text}"`)
  return [
    placeRows(part),
    names.join(' | '),
    ...traceWords(part),
    ...(words.length > 0 ? [`In words on the screen: ${words.join(' | ')}`] : []),
  ].join('\n')
}

/** The looks from left to right and down, in the order they were taken. */
function sheetOf(looks: readonly Picture[]): Picture {
  if (looks.length === 1) return looks[0]
  const rows = Array.from({ length: Math.ceil(looks.length / LOOKS_IN_A_ROW) }, (_, i) =>
    looks.slice(i * LOOKS_IN_A_ROW, (i + 1) * LOOKS_IN_A_ROW),
  )
  return contactSheet(rows, { scale: 1, gap: 4 })
}
