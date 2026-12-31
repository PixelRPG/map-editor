import type { CheckupLink, CheckupRow, CheckupSeverity } from '../services/game-checkup.model.ts'
import { checkupRowText } from '../widgets/game/checkup-words.ts'
import { usageTitle } from '../widgets/game/usage-title.ts'
import type { GameFacts } from './game-facts.ts'
import { called } from './game-names.ts'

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
    .map((row) => rowWords(after, row))
    .filter((line) => !known.has(line))
}

function rowWords(facts: GameFacts, { fact, link, places, left }: CheckupRow): string {
  const { title, subtitle } = checkupRowText(fact)
  if (left) return `- ${title}: ${left.map(({ id, name }) => called({ id, name })).join(', ')}.`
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
