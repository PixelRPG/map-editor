/**
 * Finding words the way people type them: from the start of a word, never from
 * its middle ("Ei" would find every "Stein"), and an umlaut also as "ue" or "u".
 */

const SPELLED: Readonly<Record<string, string>> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', æ: 'ae', ø: 'oe', å: 'aa' }

const isPlain = (word: string): boolean => /^[\da-z]*$/.test(word)
const withoutMarks = (word: string): string => word.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ß', 'ss')
const spelledOut = (word: string): string => withoutMarks([...word].map((letter) => SPELLED[letter] ?? letter).join(''))

const wordsIn = (text: string): string[] =>
  text
    .normalize('NFC')
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)

/** A text made ready to be searched again and again: each word in every way it may be typed. */
export type SearchedText = readonly (readonly string[])[]

export function searchedText(text: string): SearchedText {
  return wordsIn(text).map((word) =>
    isPlain(word) ? [word] : [...new Set([word, spelledOut(word), withoutMarks(word)])],
  )
}

/** What somebody typed; empty when there is no word in it. */
export type TypedWords = readonly (readonly string[])[]

/** "Brü" looks for "brü" and "brue", not for "bru": whoever types the dots means them. */
export function typedWords(typed: string): TypedWords {
  return wordsIn(typed).map((word) => (isPlain(word) ? [word] : [...new Set([word, spelledOut(word)])]))
}

/** How well a text fits, the best one first. */
export enum WordMatch {
  /** It says just this. */
  Whole = 0,
  /** It begins with these words. */
  First = 1,
  /** The words are in it. "Welcome sign" comes before sixty "Signs" for whoever types "sign". */
  Has = 2,
  /** It begins like this; the last word is still being typed. */
  Begins = 3,
  /** Words in it begin like this. */
  Part = 4,
}

/** Whether all of the words are there as they were typed; else only the beginnings of longer ones. */
export const isWholeWord = (match: WordMatch): boolean => match <= WordMatch.Has

/** How `text` fits what was typed; `null` when a word is missing in it. */
export function matchOf(text: SearchedText, typed: TypedWords): WordMatch | null {
  if (typed.length === 0) return null
  const is = (word: readonly string[] | undefined, wanted: readonly string[]) =>
    word?.some((form) => wanted.includes(form)) === true
  const begins = (word: readonly string[] | undefined, wanted: readonly string[]) =>
    word?.some((form) => wanted.some((one) => form.startsWith(one))) === true
  if (!typed.every((wanted) => text.some((word) => begins(word, wanted)))) return null
  const last = typed.length - 1
  if (typed.every((wanted, i) => is(text[i], wanted)))
    return text.length === typed.length ? WordMatch.Whole : WordMatch.First
  if (typed.every((wanted) => text.some((word) => is(word, wanted)))) return WordMatch.Has
  return typed.every((wanted, i) => (i === last ? begins : is)(text[i], wanted)) ? WordMatch.Begins : WordMatch.Part
}
