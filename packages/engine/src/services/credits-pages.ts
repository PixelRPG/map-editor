import type { MenuDetail, MenuPage, MenuRow } from '../types/MenuPage.ts'
import { CREDIT_ROLES, type CreditEntry } from '../types/data/CreditEntry.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { creditName } from './credit-words.ts'
import { CREDIT_HEADINGS, MENU_WORDS } from './menu-words.ts'

/*
 * The pages after the end of a story, as plain data: what the author says, then
 * who made the game. What their rows do is in `EndingSystem`. Design:
 * `docs/concepts/runtime-modes.md` § The end of a story.
 */

export const ENDING_PAGE = 'ending'
export const LAST_GAINS_PAGE = 'ending-gains'
export const NEXT_ROW = 'next'
export const LEAVE_ROW = 'leave'

/** The font every game is drawn with. Its licence asks for no line, its maker has earned one. */
export const FONT_CREDIT = {
  name: { en: 'Fusion Pixel Font by TakWolf', de: 'Fusion Pixel Font von TakWolf' },
  license: 'OFL-1.1',
  url: 'https://github.com/TakWolf/fusion-pixel-font',
} as const

/** As many as an upright phone shows at once with names of a usual length. */
const ENTRIES_PER_PAGE = 3
/** A row loses the lines that are higher than the window, so a longer text gets a row more. */
const ROW_CHARS = 140
/** An address or a licence is recognised by its beginning. */
const DETAIL_CHARS = 90

/** What the hero got right before the end: the line at the top that would have told it never comes. */
export function lastGainsPage(gains: readonly LocalizedText[], name: LocalizedText): MenuPage {
  const rows = gains.map((label, i): MenuRow => ({ id: `gain-${i}`, label, kind: 'text' }))
  rows.push({ id: NEXT_ROW, label: MENU_WORDS.next })
  return { id: LAST_GAINS_PAGE, title: name, rows, cancel: NEXT_ROW, onward: NEXT_ROW, cursor: 0, comesByItself: true }
}

/** What the author says at the end, in as many rows as it needs. */
export function endingWords(text: string): readonly LocalizedText[] {
  const said = plainLines(text)
  return said ? chunks(said) : [MENU_WORDS.theEnd]
}

/**
 * What the author says at the end, and the name of the game. The way out comes
 * first and is chosen: whoever has just won wants to go on, and the credits
 * after a "Next" look like a game that does not. `hasCredits` = they are offered below it.
 */
export function endingPage(text: string, name: LocalizedText, hasCredits: boolean, leave: LocalizedText): MenuPage {
  const rows = endingWords(text).map((label, i): MenuRow => ({ id: `text-${i}`, label, kind: 'text' }))
  rows.push({ id: LEAVE_ROW, label: leave })
  if (hasCredits) rows.push({ id: NEXT_ROW, label: MENU_WORDS.credits })
  return {
    id: ENDING_PAGE,
    title: name,
    rows,
    cancel: LEAVE_ROW,
    onward: LEAVE_ROW,
    cursor: 0,
    comesByItself: true,
  }
}

/**
 * Who made the game: a page or more for each role, in the order the editor
 * lists them, and the font last. None for a game that names nobody.
 */
export function creditsPages(credits: readonly CreditEntry[], leave: LocalizedText): MenuPage[] {
  if (credits.length === 0) return []
  const parts = CREDIT_ROLES.flatMap((role) => {
    const entries = credits
      .filter((entry) => entry.role === role)
      .map((entry) => ({ ...entry, name: creditName(entry) }))
    return pagesOf(entries).map((page) => ({ title: CREDIT_HEADINGS[role], entries: page }))
  })
  const all: { title: LocalizedText; entries: readonly Credited[] }[] = [
    ...parts,
    { title: MENU_WORDS.font, entries: [{ id: 'font', ...FONT_CREDIT }] },
  ]
  return all.map(({ title, entries }, i) =>
    toRead(creditsPageId(i), title, entries.flatMap(creditRows), i < all.length - 1, leave),
  )
}

export function creditsPageId(index: number): string {
  return `credits-${index}`
}

function toRead(
  id: string,
  title: LocalizedText,
  text: readonly MenuRow[],
  more: boolean,
  leave: LocalizedText,
): MenuPage {
  const rows: MenuRow[] = [...text]
  if (more) rows.push({ id: NEXT_ROW, label: MENU_WORDS.next })
  rows.push({ id: LEAVE_ROW, label: leave })
  return { id, title, rows, cancel: LEAVE_ROW, onward: more ? NEXT_ROW : LEAVE_ROW, cursor: 0 }
}

type Credited = Pick<CreditEntry, 'id' | 'license' | 'url'> & { readonly name: LocalizedText }

function pagesOf(entries: readonly Credited[]): Credited[][] {
  const pages: Credited[][] = []
  for (let i = 0; i < entries.length; i += ENTRIES_PER_PAGE) pages.push(entries.slice(i, i + ENTRIES_PER_PAGE))
  return pages
}

/** The name with licence and address below. There is no link: the picture is not a web page. */
function creditRows({ id, name, license, url }: Credited): MenuRow[] {
  const address = url?.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
  const details = [license, address]
    .map((text) => cut(oneLine(text ?? '')))
    .filter((text) => text !== '')
    .map((text): MenuDetail => ({ text }))
  // What comes with the app is short.
  const names: LocalizedText[] = typeof name === 'string' ? chunks(oneLine(name)) : [name]
  return names.map((label, i) => ({
    id: `${id}-${i}`,
    label,
    kind: 'text',
    ...(i === names.length - 1 && details.length > 0 && { details }),
  }))
}

/** Line breaks and characters nobody can see would leave holes. */
function oneLine(text: string): string {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
}

/** The line breaks are the author's, without the empty lines around them. */
function plainLines(text: string): string {
  return text
    .split(/\r\n|[\r\n\u2028\u2029]/)
    .map(oneLine)
    .join('\n')
    .trim()
}

function cut(text: string): string {
  const letters = [...text]
  return letters.length > DETAIL_CHARS ? `${letters.slice(0, DETAIL_CHARS - 1).join('')}…` : text
}

/** `text` in pieces of at most {@link ROW_CHARS}, parted at the end of a line or between words, where there are any. */
function chunks(text: string): string[] {
  const parts: string[] = []
  let rest = [...text]
  while (rest.length > ROW_CHARS) {
    const head = rest.slice(0, ROW_CHARS + 1)
    const line = head.lastIndexOf('\n')
    const space = line > ROW_CHARS / 2 ? line : head.findLastIndex((letter) => letter === ' ' || letter === '\n')
    const end = space > 0 ? space : ROW_CHARS
    parts.push(rest.slice(0, end).join(''))
    rest = rest.slice(space > 0 ? end + 1 : end)
  }
  return [...parts, rest.join('')]
}
