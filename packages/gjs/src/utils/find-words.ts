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

/**
 * Search a list of texts. What it returns answers with the places of those that
 * fit a word, the ones that are called just so before the ones that only begin
 * like it: "Tür" is a door before it is "Türkis". Where nothing fits, a slip of
 * the finger is forgiven; without a word all of them fit, as they stand.
 */
export function findAmong(texts: readonly string[]): (typed: string) => number[] {
  const held = texts.map(searchedText)
  const fitting = (words: TypedWords): number[] => {
    const matches = held.flatMap((text, i) => {
      const match = matchOf(text, words)
      return match === null ? [] : [{ i, isWhole: isWholeWord(match) }]
    })
    return [...matches.filter(({ isWhole }) => isWhole), ...matches.filter(({ isWhole }) => !isWhole)].map(({ i }) => i)
  }
  return (typed) => {
    if (!typed) return held.map((_text, i) => i)
    const words = typedWords(typed)
    const found = fitting(words)
    if (found.length > 0) return found
    const meant = meantWords(words, held)
    return meant ? fitting(meant) : []
  }
}

/** From so many letters on a slip is told from another word: "Bot" and "Boot" are two. */
const LETTERS_FOR_A_SLIP = 4

/** Whether one letter too many, too few, wrong, or two in the wrong order are all that is between them. */
function isSlip(typed: string, meant: string): boolean {
  if (Math.abs(typed.length - meant.length) > 1) return false
  const shorter = Math.min(typed.length, meant.length)
  let start = 0
  while (start < shorter && typed[start] === meant[start]) start++
  let end = 0
  while (end < shorter - start && typed.at(-1 - end) === meant.at(-1 - end)) end++
  const [left, right] = [typed.slice(start, typed.length - end), meant.slice(start, meant.length - end)]
  if (left.length <= 1 && right.length <= 1) return true
  return left.length === 2 && right.length === 2 && left[0] === right[1] && left[1] === right[0]
}

/**
 * What somebody may have meant whose words are in none of `texts`: the words
 * there that are one slip away, or else the beginnings of longer ones. To be
 * asked only when nothing was found, and searched for like {@link typedWords}.
 * `null` when there is no such word.
 */
export function meantWords(typed: TypedWords, texts: Iterable<SearchedText>): TypedWords | null {
  const forms = new Set<string>()
  for (const text of texts) for (const word of text) for (const form of word) forms.add(form)
  let isGuess = false
  const meant: (readonly string[])[] = []
  for (const wanted of typed) {
    const near = nearest(wanted, forms)
    if (near === null) return null
    if (near !== wanted) isGuess = true
    meant.push(near)
  }
  return isGuess ? meant : null
}

function nearest(wanted: readonly string[], forms: ReadonlySet<string>): readonly string[] | null {
  const words = new Set<string>()
  const beginnings = new Set<string>()
  // As it was typed: "Tür" does not get longer by being "tuer" too.
  const long = wanted[0].length >= LETTERS_FOR_A_SLIP ? wanted : []
  for (const form of forms) {
    if (wanted.some((one) => form.startsWith(one))) return wanted
    for (const one of long) {
      if (isSlip(one, form)) words.add(form)
      else if (words.size === 0) {
        for (let length = Math.max(LETTERS_FOR_A_SLIP, one.length - 1); length <= one.length + 1; length++)
          if (form.length > length && isSlip(one, form.slice(0, length))) beginnings.add(form.slice(0, length))
      }
    }
  }
  if (words.size > 0) return [...words]
  return beginnings.size > 0 ? [...beginnings] : null
}
