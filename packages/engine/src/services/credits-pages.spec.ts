/** Who made the game, as pages: in which order, and whole on the smallest screens whatever somebody wrote. */
import { describe, expect, it } from '@gjsify/unit'
import type { MenuPage } from '../types/MenuPage.ts'
import { CREDIT_ROLES, type CreditEntry } from '../types/data/CreditEntry.ts'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'
import { SHIPPED_CREDITS } from './credit-words.ts'
import { creditsPages, endingPage, FONT_CREDIT } from './credits-pages.ts'
import { menuLayout, menuLineWidth, menuRowLines, menuRowsShown } from './menu-layout.ts'
import { CREDIT_HEADINGS, MENU_WORDS } from './menu-words.ts'
import { pixelAdvance } from './pixel-font.ts'

const SIZES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 1280, height: 720 },
]
const LANGUAGES = ['en', 'de'] as const

const credit = (id: string, over: Partial<CreditEntry> = {}): CreditEntry => ({ id, role: 'art', name: id, ...over })
const said = (text: LocalizedText | undefined, language: string) => resolveText(text, language, 'en')
const pagesFor = (...credits: CreditEntry[]) => creditsPages(credits, MENU_WORDS.toTitle)
const letters = (text: string) => text.replace(/[\s-]/g, '')

const LONG_NAME = 'The whole class of the school by the river and everybody who helped them with the drawings. '.repeat(
  6,
)
const HARD: CreditEntry[] = [
  credit('long', { name: LONG_NAME, license: 'CC BY-SA 4.0', url: `https://example.org/${'a'.repeat(400)}` }),
  credit('word', { name: 'Donaudampfschifffahrtsgesellschaft'.repeat(8) }),
  credit('odd', { name: 'Zoë 🦊\n<b>李</b> & "Ömer"\t%s ُ', license: '' }),
]

/** What a page looks like on a screen: its words, and whether all of it is inside. */
function drawn(page: MenuPage, size: { width: number; height: number }, language: string) {
  const layout = menuLayout(
    { viewport: size, ratio: 1 },
    {
      title: said(page.title, language),
      rows: page.rows.map(({ label, details }) => ({
        label: said(label, language),
        details: details?.map(({ text }) => ({ text: said(text, language) })),
      })),
    },
    pixelAdvance,
  )
  const { window, list, rows, k } = layout
  const isWithin =
    window.x >= 0 && window.y >= 0 && window.x + window.width <= size.width && window.y + window.height <= size.height
  const isWrapped = rows.every((row) =>
    menuRowLines(row).every((line) => menuLineWidth(line, pixelAdvance) * k <= list.width),
  )
  const isReached = rows.every((row, i) => row.height * k <= list.height && menuRowsShown(layout, i) >= 1)
  return { fits: isWithin && isWrapped && isReached, words: rows.flatMap(({ label }) => label).join('') }
}

export default async () => {
  await describe('the credits of a game', async () => {
    await it('have a page for each role in the order of the editor, and the font at the end', async () => {
      const all = [...CREDIT_ROLES].reverse().map((role) => credit(role, { role }))
      const titles = pagesFor(...all).map(({ title }) => title)
      expect(titles).toStrictEqual([...CREDIT_ROLES.map((role) => CREDIT_HEADINGS[role]), MENU_WORDS.font])
      expect(pagesFor(credit('a')).at(-1)?.rows[0].label).toBe(FONT_CREDIT.name)
    })

    await it('are not there where nobody is named', async () => {
      expect(pagesFor()).toStrictEqual([])
    })

    await it('say in the language of the player what comes with the app, and leave the words of the author', async () => {
      const label = (id: string, name: string) => pagesFor(credit(id, { name }))[0].rows[0].label
      const { en, de } = SHIPPED_CREDITS['plum-figure']
      for (const name of [en, de]) {
        expect([said(label('plum-figure', name), 'en'), said(label('plum-figure', name), 'de')]).toStrictEqual([en, de])
      }
      expect(label('plum-figure', 'Plum, my own')).toBe('Plum, my own')
      expect(label('toString', 'A song')).toBe('A song')
    })

    await it('name everybody of a hundred once, in their order', async () => {
      const names = Array.from({ length: 100 }, (_, i) => `Somebody ${i}`)
      const pages = pagesFor(...names.map((name, i) => credit(`c${i}`, { name })))
      const read = pages.slice(0, -1).flatMap(({ rows }) => rows.filter(({ kind }) => kind === 'text'))
      expect(read.map(({ label }) => label)).toStrictEqual(names)
      expect(new Set(pages.map(({ id }) => id)).size).toBe(pages.length)
      for (const { rows, onward, cancel } of pages.slice(0, -1)) {
        expect([rows.length <= 5, onward, cancel]).toStrictEqual([true, 'next', 'leave'])
      }
      expect([pages.at(-1)?.onward, pages.at(-1)?.rows.length]).toStrictEqual(['leave', 2])
    })

    await it('leave out what an entry does not have, and write an address without its beginning', async () => {
      const [page] = pagesFor(credit('a'), credit('b', { license: ' ', url: 'https://www.example.org/' }))
      expect(page.rows.slice(0, 2)).toStrictEqual([
        { id: 'a-0', label: 'a', kind: 'text' },
        { id: 'b-0', label: 'b', kind: 'text', details: [{ text: 'example.org' }] },
      ])
    })

    await it('stay in the frame with every letter of a name, on every screen and in both languages', async () => {
      const pages = pagesFor(...HARD, ...CREDIT_ROLES.map((role) => credit(role, { role })))
      for (const size of SIZES) {
        for (const language of LANGUAGES) {
          expect(pages.map((page) => drawn(page, size, language).fits)).toStrictEqual(pages.map(() => true))
          const { words } = drawn(pages[0], size, language)
          for (const { name } of HARD.slice(0, 2)) expect(letters(words)).toContain(letters(name))
        }
      }
    })

    await it('have no hole where a name has a line break or a tab', async () => {
      const [page] = pagesFor(HARD[2])
      expect(page.rows[0].label).toBe('Zoë 🦊 <b>李</b> & "Ömer" %s ُ')
      expect(page.rows[0].details).toBe(undefined)
    })
  })

  await describe('the page at the end of a story', async () => {
    await it('says the words of the author under the name of the game', async () => {
      const page = endingPage('  Home at last.\r\nGood night! ', 'Mill', true, MENU_WORDS.done)
      expect([page.title, page.rows[0].label]).toStrictEqual(['Mill', 'Home at last.\nGood night!'])
      // The way out is chosen, and a press anywhere takes it; the credits say what they are.
      expect(page.rows.slice(1).map(({ id }) => id)).toStrictEqual(['leave', 'next'])
      expect([page.onward, page.cancel, page.rows[2].label]).toStrictEqual(['leave', 'leave', MENU_WORDS.credits])
    })

    await it('has words of its own, and one way out where nobody is named', async () => {
      const page = endingPage(' \n ', 'Mill', false, MENU_WORDS.done)
      expect(LANGUAGES.map((language) => said(page.rows[0].label, language))).toStrictEqual(['The End', 'Ende'])
      expect([page.rows.length, page.onward]).toStrictEqual([2, 'leave'])
    })

    await it('parts a long text where a line of it ends, not in the middle of the next one', async () => {
      const [first, second] = ['All of them came to the feast. '.repeat(4).trim(), 'You found four of five secrets.']
      const { rows } = endingPage(`${first}\n${second}`, 'Mill', false, MENU_WORDS.done)
      expect(rows.slice(0, 2).map(({ label }) => label)).toStrictEqual([first, second])
      // A short line at the top is no place to part.
      const short = endingPage(`The End\n${first} ${second}`, 'Mill', false, MENU_WORDS.done).rows[0].label
      expect(String(short).length > 100).toBe(true)
    })

    await it('stays in the frame with a long text, whole', async () => {
      const page = endingPage(LONG_NAME, LONG_NAME, true, MENU_WORDS.toTitle)
      for (const size of SIZES) {
        const { fits, words } = drawn(page, size, 'de')
        expect([fits, letters(words).startsWith(letters(LONG_NAME))]).toStrictEqual([true, true])
      }
    })
  })
}
