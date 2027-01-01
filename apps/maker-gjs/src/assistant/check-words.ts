import { listedLocales, textLanguages } from '@pixelrpg/engine'

import type { CheckupLink, CheckupRow, CheckupSeverity } from '../services/game-checkup.model.ts'
import type { LeftToDo } from '../services/left-to-do.ts'
import { checkupRowText } from '../widgets/game/checkup-words.ts'
import { usageTitle } from '../widgets/game/usage-title.ts'
import type { GameFacts } from './game-facts.ts'
import { called } from './game-names.ts'
import { type MissingText, missingTexts } from './text-words.ts'

/** What the rows of each kind have in common, the worst first. */
const TITLES: Readonly<Record<CheckupSeverity, string>> = {
  ready: '',
  problem: 'WRONG, the game does not work there',
  hint: 'MAYBE wrong, unless it is meant so',
  note: 'NOT DONE YET or not used, and no fault',
}
const SEVERITIES = Object.keys(TITLES) as CheckupSeverity[]

/** The Checkup of the maker with its own sentences, and with places another tool takes. */
export function checkWords(facts: GameFacts, rows: readonly CheckupRow[]): string {
  const bySeverity = Map.groupBy(rows, ({ severity }) => severity)
  const count = (severity: CheckupSeverity) => bySeverity.get(severity)?.length ?? 0
  const parts = SEVERITIES.flatMap((severity) => {
    const lines = (bySeverity.get(severity) ?? []).map((row) => rowWords(facts, row))
    return lines.length > 0 && TITLES[severity] ? [`${TITLES[severity]}:`, ...lines] : lines
  })
  return [
    `The Checkup of ${called(facts.data)}: ${count('problem')} wrong, ${count('hint')} maybe wrong. Places are map column,row.`,
    ...parts,
  ].join('\n')
}

/** What the Checkup says now and did not before, the worst first; what was wrong already is no news. */
export function newRows(
  [before, rowsBefore]: readonly [GameFacts, readonly CheckupRow[]],
  [after, rowsAfter]: readonly [GameFacts, readonly CheckupRow[]],
): string[] {
  const known = new Set(rowsBefore.map((row) => rowWords(before, row)))
  return SEVERITIES.flatMap((severity) => rowsAfter.filter((row) => row.severity === severity && TITLES[severity]))
    .map((row) => (row.fact.kind === 'texts-missing' ? newlyMissing(before, after, row.fact) : rowWords(after, row)))
    .filter((line) => line !== null && !known.has(line))
}

/** So many rows that are gone are named. */
const MOST_GONE = 6

/** What the Checkup said before and does not say any more, in one line; `null` for nothing. */
export function goneRows(before: readonly CheckupRow[], after: readonly CheckupRow[]): string | null {
  const still = new Set(after.map(({ id }) => id))
  const gone = SEVERITIES.flatMap((severity) => before.filter((row) => row.severity === severity && TITLES[severity]))
    .filter(({ id }) => !still.has(id))
    .map(({ fact }) => checkupRowText(fact).title)
  if (gone.length === 0) return null
  const more = gone.length - MOST_GONE
  return `No longer: ${gone.slice(0, MOST_GONE).join('; ')}${more > 0 ? `; and ${more} more` : ''}.`
}

type TextsMissing = Extract<CheckupRow['fact'], { readonly kind: 'texts-missing' }>

/** Texts are made one after the other, so only the new ones are told; none where some were written meanwhile. */
function newlyMissing(before: GameFacts, after: GameFacts, fact: TextsMissing): string | null {
  const { code } = fact
  const known = new Set(missingTexts(before, code).map(({ mark }) => mark))
  const isNew = missingTexts(after, code).filter(({ mark }) => !known.has(mark))
  if (isNew.length === 0) return null
  const same = Object.fromEntries(listedLocales(textLanguages(after.data)).map((locale) => [locale, 'Pip']))
  const hint = isNew.some(({ isName }) => isName) ? ` A name that is the same in all: ${JSON.stringify(same)}.` : ''
  return `- ${checkupRowText(fact).title}. New: ${firstOf(isNew)}${hint}`
}

/** So many missing texts are named, of a game without any in one language too. */
const MOST_TEXTS = 12

/** The same words of one holder, as the speaker of each line, are told once. */
function firstOf(texts: readonly MissingText[]): string {
  const told = [...Map.groupBy(texts, ({ words }) => words)].slice(0, MOST_TEXTS)
  const more = told.reduce((left, [, same]) => left - same.length, texts.length)
  const first = told.map(([words, { length }]) => (length > 1 ? `${words} (${length} times)` : words))
  return `${first.join('; ')}${more > 0 ? `; and ${more} more, look_at_game with "part": "words" has them all` : ''}.`
}

/** `Little stone (pebble)`: whoever hears of it knows it by its name, and another tool takes the id. */
const nameFirst = ({ id, name }: LeftToDo): string =>
  !name || name.toLowerCase() === id.toLowerCase() ? id : `${name} (${id})`

function rowWords(facts: GameFacts, { fact, link, places, left }: CheckupRow): string {
  const { title, subtitle } = checkupRowText(fact)
  if (left) return `- ${title}: ${left.map(nameFirst).join(', ')}.`
  if (fact.kind === 'texts-missing') return `- ${title}. ${subtitle} ${firstOf(missingTexts(facts, fact.code))}`
  const where = places
    ? places.map((place) => {
        const at = place.link && whereWords(facts, place.link)
        return `${usageTitle(place) || 'a door'}${at ? `, ${at}` : ''}`
      })
    : [link && whereWords(facts, link)].filter((at) => at !== null)
  return `- ${title}.${subtitle && ` ${subtitle}`}${where.length > 0 ? ` Look at: ${where.join('; ')}.` : ''}`
}

/** What a tap on the row opens in the maker, as something to ask the other tools for; `null` for a page. */
function whereWords({ maps }: GameFacts, { action, target }: CheckupLink): string | null {
  if (typeof target === 'object') {
    if (!target) return null
    const [mapId, placementId] = target
    const placement = maps.find(({ id }) => id === mapId)?.objectPlacements?.find(({ id }) => id === placementId)
    return placement ? `${mapId} ${placement.tileX},${placement.tileY}` : mapId
  }
  switch (action) {
    case 'win.open-character':
    case 'win.open-object':
      return `${target} in the library`
    case 'win.open-scene-by-id':
    case 'win.show-in-world':
    case 'win.map-mood':
      return `map ${target}`
    case 'win.open-tileset':
      return `sheet ${target}`
    case 'win.edit-item':
      return `item ${target}`
    case 'win.edit-routine':
      return `routine ${target}`
    case 'win.edit-task':
      return `task ${target}`
    default:
      return null
  }
}
