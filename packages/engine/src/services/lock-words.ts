import { type Condition, type ConditionState, conditionLeaves, evaluateCondition } from '../types/data/Condition.ts'
import { coins } from './menu-words.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'

/** What a lock says that nobody has written words for. The game adds what is missing, see {@link lockWords}. */
export const LOCKED_WORDS = {
  en: 'It is locked.',
  de: 'Es ist abgeschlossen.',
} as const satisfies Record<string, LocalizedText>

/** What a lock says that no item opens. */
export const LOCKED_BY_SWITCH_WORDS = {
  en: 'It is locked. Something else opens it.',
  de: 'Es ist abgeschlossen. Etwas anderes öffnet es.',
} as const satisfies Record<string, LocalizedText>

const needs = (what: { en: string; de: string }) => ({
  en: `${LOCKED_WORDS.en} You need ${what.en}.`,
  de: `${LOCKED_WORDS.de} Du brauchst ${what.de}.`,
})

const needsPlayers = (count: number) => ({
  en: `${LOCKED_WORDS.en} At least ${count} have to play.`,
  de: `${LOCKED_WORDS.de} Dafür müssen mindestens ${count} mitspielen.`,
})

/** Whether the game adds to `text` what is missing: the words of a new lock, in one of their languages. */
export function isLockedText(text: string): boolean {
  return languageOf(text) !== undefined
}

const languageOf = (text: string) =>
  (Object.keys(LOCKED_WORDS) as (keyof typeof LOCKED_WORDS)[]).find((code) => LOCKED_WORDS[code] === text.trim())

/**
 * What a lock says instead of the bare `text` "It is locked.": what `condition`
 * misses in `state`, by the name it has in the played language. It is found out
 * when it is said, so another name or another key is right at once, also in an
 * old game. Any words somebody wrote are said as they are.
 */
export function lockWords(
  text: string,
  condition: Condition,
  state: ConditionState,
  items: readonly ItemDefinition[],
  { locale, fallback }: { locale: string; fallback: string },
): string {
  const language = languageOf(text)
  if (!language || ('type' in condition && condition.type === 'not')) return text
  const missing = conditionLeaves(condition).filter((leaf) => !evaluateCondition(leaf, state))
  const wanted = missing.flatMap((leaf) => ('itemId' in leaf ? [leaf] : []))
  const prices = missing.flatMap((leaf) => ('amount' in leaf && leaf.equals !== false ? [leaf.amount] : []))
  if (wanted.length === 0 && prices.length === 0) {
    const players = missing.flatMap((leaf) => ('atLeast' in leaf && leaf.equals !== false ? [leaf.atLeast] : []))
    if (players.length > 0 && players.length === missing.length) return needsPlayers(Math.max(...players))[language]
    const isSwitched = missing.length > 0 && missing.every((leaf) => 'flag' in leaf && !('op' in leaf))
    return isSwitched ? LOCKED_BY_SWITCH_WORDS[language] : text
  }
  const names = wanted.map(({ itemId, qty = 1 }) => {
    const name = items.find(({ id }) => id === itemId)?.name
    return name === undefined ? '' : { count: qty > 1 ? `${qty} × ` : '', name: resolveText(name, locale, fallback) }
  })
  // Of two keys that both fit nobody could say which; one that is gone has no name.
  if (names.includes('') || (names.length + prices.length > 1 && 'type' in condition && condition.type === 'any'))
    return text
  const said = names.flatMap((one) => (one === '' ? [] : [one]))
  const purse = prices.length > 0 ? [coins(Math.max(...prices))] : []
  return needs({
    en: [...said.map(({ count, name }) => `${count}“${name}”`), ...purse.map(({ en }) => en)].join(', '),
    de: [...said.map(({ count, name }) => `${count}„${name}“`), ...purse.map(({ de }) => de)].join(', '),
  })[language]
}
