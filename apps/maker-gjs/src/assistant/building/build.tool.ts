import { GameProjectFormat, missedGameSystems, sameJsonValue, withGameSystemEnabled } from '@pixelrpg/engine'

import { ENTRY_ERRORS, entryName, MAX_ENTRIES } from '../../services/built-entries.ts'
import { MAX_NEW_MAPS, MAX_NEW_TILES, tilesOn } from '../../services/step-maps.ts'
import type { BuiltStep } from '../../services/built-step.ts'
import { Asked } from '../asked.ts'
import { goneRows, newRows } from '../check-words.ts'
import { checkupNow } from '../check.tool.ts'
import { hasStepsOfSomebody } from '../keep-steps.ts'
import { stepWords, strips, stripWords } from '../movement-words.ts'
import type { GameFacts } from '../game-facts.ts'
import { type Answer, Refusal, type Tool } from '../tool.ts'
import type { Workbench } from '../workbench.ts'
import { paintsForBareMaps } from './bare-maps.ts'
import { helpAbout, TOPICS } from './build-help.ts'
import { differenceWords } from './build-words.ts'
import { workOut } from './changes.ts'
import { changeGame, type Difference, differenceBetween, isNothing } from './difference.ts'
import { Draft } from './draft.ts'
import { noteIdleHelpers, readyForFights, refuseIdleKit } from './fighting.ts'
import { newlyNeverAsked } from './never-asked.ts'
import { newHeroNotes } from './hero-notes.ts'
import { newlyInTheWay, newlyInWalls, walkedThrough } from './in-the-way.ts'
import type { Sheets } from './map-canvas.ts'
import { notThereAtFirst } from './not-there-at-first.ts'
import { keptMaps } from './maps-that-go.ts'
import { Names } from './names.ts'
import { nextStep } from './next-step.ts'
import { paintedWords } from './painted-words.ts'
import { stillUsed } from './still-used.ts'
import { takeBack } from './taken-back.ts'
import { wherePlaced } from './where-placed.ts'

/** Makes and changes what is in the game, in pieces as large as a thought. */
export const buildTool: Tool = {
  name: 'build',
  isReading: false,
  description:
    'Make a person, thing, item, task, map or door, paint a map, let pictures move by themselves, say where the game begins, how it ends and who plays, change, move or remove something, also a map. One call is one thought and is taken back as one: ' +
    'all of it is done, or nothing and you hear everything that is wrong. {"why": "a miller", "changes": [{"person": ' +
    '"Miller", "looks": "people-merchant", "at": ["village", 6, 9], "talk": "Good morning!"}]}. "help" with topics ' +
    'first, one or a list: it tells the fields and what a talk can do.',
  input: {
    type: 'object',
    additionalProperties: false,
    properties: {
      why: { type: 'string', description: 'What it is for, in a few words. The person sees it.' },
      changes: { type: 'array', items: { type: 'object' }, description: 'Each is about one name.' },
      only_try: { type: 'boolean', description: 'Say what would be there, and change nothing.' },
      undo: { type: 'string', description: 'Take back an earlier call by its name, "b1". Alone.' },
      help: {
        type: ['string', 'array'],
        items: { type: 'string' },
        description: `One or a list of ${TOPICS.join(', ')}. Alone. Changes nothing.`,
      },
    },
  },
  onlyReads: (input) => typeof input === 'object' && input !== null && 'help' in input,

  async run(input, bench) {
    const asked = new Asked(input, ['why', 'changes', 'only_try', 'undo', 'help'])
    const alone = ['help', 'undo'].find((key) => asked.has(key))
    if (alone && asked.written().some((key) => key !== alone && !(alone === 'undo' && key === 'only_try'))) {
      asked.refuse(alone, 'stands alone')
    }
    const topics = topicsAsked(asked)
    if (topics) return { text: helpAbout(topics) }
    const [undo, isTry] = [asked.text('undo'), asked.flag('only_try')]
    const before: GameFacts = { data: bench.store.data, maps: bench.store.mapDatas() }
    const { store } = bench
    const deletedMaps = store.deleted.list('map').map(({ mapData }) => mapData)
    const draft = new Draft(before, store.idMark(), store.maps.takenMapIds(), deletedMaps)
    if (undo !== undefined) {
      const { why, difference, isUndo: wasUndo = false } = bench.pieces.find(undo)
      // A part of the game that was switched on stays on in the open app: alone it does nothing.
      takeBack(
        draft,
        bench.game.isOpenInApp ? { ...difference, systems: undefined } : difference,
        undo,
        bench.store.resource?.spriteSets ?? new Map(),
      )
      return done(bench, { why: `${TAKEN_BACK}${why}`, before, draft, isTry, isUndo: true, isUnmade: !wasUndo })
    }
    const why = asked.neededText('why')
    const changes = asked.list('changes') ?? asked.refuse('changes', 'is missing')
    const { resource } = bench.store
    if (!resource) throw new Refusal('No game is open.')
    workOut(changes, {
      names: new Names(draft),
      ground: new Map(resource.maps),
      sheets: new Map(resource.spriteSets),
      pictures: (places) => store.pictures.readAll(places),
      hasStepsOfSomebody: (place, now) => hasStepsOfSomebody(bench, place, now),
    })
    return done(bench, { why, before, draft, isTry })
  },
}

interface Worked {
  readonly why: string
  readonly before: GameFacts
  readonly draft: Draft
  readonly isTry: boolean
  readonly isUndo?: boolean
  /** The maps that go are new ones of a call that is taken back. */
  readonly isUnmade?: boolean
}

const toldWithHouses = ({ movedHouses, steppedAside, wentAlong }: Draft) =>
  new Set([...movedHouses.flatMap(({ things }) => things), ...steppedAside, ...wentAlong])

/** Checks the copy as a whole, does to the game what makes it the same, and says what is there now. */
async function done(bench: Workbench, worked: Worked): Promise<Answer> {
  const { why, before: now, draft, isTry, isUndo = false, isUnmade = false } = worked
  // The game itself changes below, and the answer needs both.
  const before: GameFacts = { data: structuredClone(now.data), maps: structuredClone(now.maps) }
  refuseIdleKit(draft)
  switchOnWhatIsUsed(before, draft)
  readyForFights(before.data, draft)
  noteIdleHelpers(draft)
  const sheets: Sheets = bench.store.resource?.spriteSets ?? new Map()
  const { bridges, moves, moving } = draft
  const difference = {
    ...differenceBetween(before, draft, sheets),
    ...(bridges.length > 0 ? { bridges } : {}),
    ...(moves.length > 0 ? { moves } : {}),
  }
  if (isNothing(difference)) throw new Refusal('It is like that already.')
  const wrong = [...stillUsed(before, draft, difference), ...notToBeSaved(difference)]
  if (wrong.length > 0) throw new Refusal(wrong.join('\n'))
  const rowsBefore = await checkupNow(bench.store)
  const kept = isTry ? null : bench.pieces.keep({ why, difference, ...(isUndo && { isUndo }) })
  const answer = async () => {
    changeGame(bench.store, difference, { isUnmade })
    const after: GameFacts = { data: bench.store.data, maps: bench.store.mapDatas() }
    const rowsAfter = await checkupNow(bench.store)
    const news = newRows([before, rowsBefore], [after, rowsAfter])
    const gone = goneRows(rowsBefore, rowsAfter)
    const { words, pictures } = await wherePlaced(bench, after, difference)
    const next = isTry || isUndo ? null : nextStep(before, after, difference)
    const through = isUndo ? null : walkedThrough(before, after)
    const text = [
      kept ? `${why}. Done as ${kept}; {"undo": "${kept}"} takes it back.` : `${why}. Only tried, nothing was changed.`,
      ...differenceWords(before, after, difference, toldWithHouses(draft)),
      ...paintedWords([before, after], difference.painted, sheets, draft),
      ...draft.notes,
      ...moving.map(stepWords),
      ...stripWords(moving, bench.pictures),
      ...(kept && !isUnmade ? keptMaps(difference) : []),
      ...newlyInTheWay(before, after),
      ...newlyInWalls(before, after, difference.painted, sheets),
      ...(through ? [through] : []),
      ...newlyNeverAsked(before, after),
      ...(isUndo ? [] : newHeroNotes(before, after)),
      ...words,
      ...notThereAtFirst(after, difference),
      ...(isUndo ? [] : paintsForBareMaps(after, difference, sheets)),
      ...(news.length > 0 ? ['The Checkup says since then:', ...news] : ['The Checkup finds nothing new.']),
      ...(gone ? [gone] : []),
      ...(next ? [next] : []),
    ].join('\n')
    return { text, pictures: [...pictures, ...strips(moving, bench.pictures)] }
  }
  try {
    return await bench.game.atOnce(answer, {
      isTry,
      step: () => stepForApp(why, difference, isUnmade, draft.languages.default),
    })
  } catch (error) {
    if (kept) bench.pieces.drop(kept)
    throw error
  }
}

const TAKEN_BACK = 'Taken back: '

/**
 * What of a call the app does while the game is open there; the rest is refused, with what it is.
 * The person reads what it was about, and not how often it was taken back.
 */
function stepForApp(why: string, difference: Difference, isUndo: boolean, language: string): BuiltStep {
  const { painted, places, records, maps, systems: switches, ...rest } = difference
  const about = why.split(TAKEN_BACK).at(-1) ?? why
  const systems = switchedOn(switches)
  const others = [
    ...(isUndo ? [] : records.filter(({ after }) => !after)).flatMap(({ before }) =>
      before ? `deleting "${entryName(before, language)}"` : [],
    ),
    ...(isUndo ? [] : maps.filter(({ after }) => !after)).map(({ id }) => `deleting the map ${id}`),
    ...(systems ? [] : ['what the game can do']),
    ...Object.entries(rest).flatMap(([key, part]) =>
      Array.isArray(part) && part.length === 0 ? [] : (OTHERS[key as keyof typeof OTHERS] ?? []),
    ),
  ]
  if (others.length > 0 || !systems)
    throw new Refusal(
      'The game is open in the maker on this computer. While it is, "build" makes maps and paints on them, puts down, ' +
        'moves and removes who and what stands there, and makes and changes people, things, items, tasks and talks. ' +
        `This call also changes: ${[...new Set(others)].join(', ')}. ` +
        'Leave that out, or ask for the game to be closed: going back to the list of games is enough. Then call again.',
    )
  if (records.length > MAX_ENTRIES)
    throw new Refusal(
      `This call changes ${records.length} people, things, items, tasks and flags. While the game is open in the maker, ` +
        `one call changes at most ${MAX_ENTRIES}. Make two calls of it.`,
    )
  if (maps.length > MAX_NEW_MAPS || tilesOn(maps) > MAX_NEW_TILES)
    throw new Refusal(
      `This call makes ${maps.length} ${maps.length === 1 ? 'map' : 'maps'} with ${tilesOn(maps)} tiles. While the game is open in the ` +
        `maker, one call makes at most ${MAX_NEW_MAPS} maps with ${MAX_NEW_TILES} tiles in all. Make smaller calls of it.`,
    )
  return { why: about, painted, places, maps, records, systems, ...(isUndo ? { isUndo } : {}) }
}

/** The game systems a call switches on; `null` when it does anything else to them. */
function switchedOn(switches: Difference['systems']): string[] | null {
  const { before, after } = switches ?? {}
  const ids = Object.keys({ ...before, ...after }).filter((id) => !sameJsonValue(before?.[id], after?.[id]))
  const isOnlyOn = (id: string) =>
    after?.[id]?.enabled === true && sameJsonValue(before?.[id]?.config ?? {}, after[id].config ?? {})
  return ids.every(isOnlyOn) ? ids : null
}

const OTHERS: Partial<Record<keyof Difference, string>> = {
  start: 'where the game begins',
  sizes: 'the size of a map',
  names: 'the name of a map or the game',
  heroes: 'who plays',
  airs: 'the music or the light of a map',
  areas: 'the areas of a map',
  floors: 'the ground of a map',
  bridges: 'what is a bridge',
  moves: 'pictures that move',
}

/** A task in a game whose tasks are switched off would be there and never be seen. */
function switchOnWhatIsUsed(before: GameFacts, { data, maps }: Draft): void {
  const missed = (facts: GameFacts) =>
    missedGameSystems({ project: facts.data, maps: facts.maps }).map(({ spec }) => spec.id)
  const known = new Set(missed(before))
  for (const id of missed({ data, maps })) {
    if (!known.has(id)) data.gameSystems = withGameSystemEnabled(data.gameSystems, id, true)
  }
}

/** What the file of the game would not take. The words of a call make nothing of the kind, a "step" in it can. */
const notToBeSaved = ({ records, places }: Difference): string[] =>
  [
    ...records.map(({ list, id, after }) => [id, after && ENTRY_ERRORS[list](after)] as const),
    ...places.map(({ id, after }) => [id, after?.inline && GameProjectFormat.entityError(after.inline)] as const),
  ].flatMap(([id, error]) => (error ? [`"${id}" cannot be saved: ${error}.`] : []))

function topicsAsked(asked: Asked): readonly string[] | undefined {
  const topics = asked.texts('help')
  const strange = topics?.filter((topic) => !TOPICS.includes(topic)) ?? []
  if (topics?.length === 0 || strange.length > 0) {
    asked.refuse(
      'help',
      `has to be some of ${TOPICS.join(', ')}${strange.length > 0 ? `, not ${strange.join(', ')}` : ''}`,
    )
  }
  return topics && [...new Set(topics)]
}
