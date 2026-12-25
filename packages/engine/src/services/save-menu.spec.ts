import { describe, expect, it } from '@gjsify/unit'
import { SaveDamage } from '../format/save-file.ts'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'
import type { MenuPage, MenuRow } from '../types/index.ts'
import { MENU_WORDS, playTime, SAVE_FAILED_WORDS, savedTime } from './menu-words.ts'
import { menuLayout, menuRowLines } from './menu-layout.ts'
import { isMenuStop } from './menu-view.ts'
import { pixelAdvance } from './pixel-font.ts'
import { cardPage, loadPage, type SaveCardFailure, saveChoiceOf, savePage } from './save-menu.ts'
import { SaveRefusal } from './save-refusal.ts'
import { type SaveHeader, type SaveSlotId, type SaveSlotInfo, SaveWrite } from './save-store.ts'

const HOUR = 3_600_000
const MINUTE = 60_000
const SAVED_AT = '2026-12-23T18:17:00.000Z'

const header = (over: Partial<SaveHeader> = {}): SaveHeader => ({
  projectId: 'p',
  projectName: 'P',
  savedAt: SAVED_AT,
  mapName: 'The old mill',
  playTimeMs: HOUR + 5 * MINUTE,
  playerId: 'local',
  newer: false,
  ...over,
})
const ok = (slotId: SaveSlotId, over: Partial<SaveHeader> = {}): SaveSlotInfo => ({
  slotId,
  kind: 'ok',
  header: header(over),
})
const damaged = (slotId: SaveSlotId, older: SaveHeader | null, damage = SaveDamage.Unreadable): SaveSlotInfo => ({
  slotId,
  kind: 'damaged',
  damage,
  older,
})
const SLOTS: SaveSlotInfo[] = [{ slotId: '1', kind: 'empty' }, ok('2'), damaged('3', header()), ok('auto')]

const said = (text: LocalizedText | undefined, lang = 'en') => resolveText(text, lang, 'en')
const lines = (row: MenuRow | undefined, lang?: string) => (row?.details ?? []).map(({ text }) => said(text, lang))
const rowOf = (page: MenuPage | null, id: string) => page?.rows.find((row) => row.id === id)
const ids = (page: MenuPage | null) => page?.rows.map(({ id }) => id)
const time = (lang: string) => said(savedTime(SAVED_AT, lang) ?? '', lang)

export default async () => {
  await describe('the page of the saves', async () => {
    await it('has a card for each slot, and the autosave is only to be read', async () => {
      const page = savePage({ slots: SLOTS }, 'en')
      expect(ids(page)).toStrictEqual(['back', '1', '2', '3', 'auto'])
      expect(page.rows.map(({ kind }) => kind)).toStrictEqual([undefined, undefined, undefined, undefined, 'text'])
      expect([page.cursor, 'cancel' in page]).toStrictEqual([1, false])
    })

    await it('begins on the card used last in this run, else on the first one', async () => {
      const slots = [ok('1', { savedAt: '2026-12-23T20:00:00.000Z' }), ok('2'), ok('3'), ok('auto')]
      const begins = (own: SaveSlotId[], known: SaveSlotInfo[] | null = slots) => {
        const page = savePage({ slots: known, own: new Set(own) }, 'en')
        return page.rows[page.cursor].id
      }
      expect(begins([])).toBe('1')
      expect(begins(['2'])).toBe('2')
      expect(begins(['1', '2', 'auto'])).toBe('1')
      expect(begins(['auto'])).toBe('1')
      // Before the store has answered.
      expect(begins(['2'], null)).toBe('1')
    })

    await it('says above the cards that the saves of a test run go, and begins on a card all the same', async () => {
      const page = savePage({ slots: SLOTS, isForTestRun: true }, 'en')
      expect(ids(page)).toStrictEqual(['back', 'test-run', '1', '2', '3', 'auto'])
      expect(page.rows[1]).toStrictEqual({ id: 'test-run', label: MENU_WORDS.savesOfTestRun, kind: 'text' })
      expect(page.rows[page.cursor].id).toBe('1')
    })

    await it('begins on the way back when no card can be picked', async () => {
      expect(savePage({ slots: null, unreadable: true }, 'en').cursor).toBe(0)
    })

    await it('tells the map, the time played and the day of a save, in the language of the player', async () => {
      const page = savePage({ slots: SLOTS }, 'de')
      expect(lines(rowOf(page, '1'))).toStrictEqual(['Empty'])
      expect(lines(rowOf(page, '2'))).toStrictEqual(['The old mill', '1 hour 5 minutes', time('en')])
      expect(lines(rowOf(page, '2'), 'de')).toStrictEqual(['The old mill', '1 Stunde 5 Minuten', time('de')])
      expect(lines(rowOf(page, 'auto'))).toStrictEqual(lines(rowOf(page, '2')))
      expect(time('en') === time('de')).toBe(false)
    })

    await it('leaves out what the save does not say', async () => {
      const page = savePage({ slots: [ok('1', { savedAt: null, mapName: '', playTimeMs: 0 })] }, 'en')
      expect(lines(rowOf(page, '1'))).toStrictEqual(['Less than a minute'])
    })

    await it('says when a save is damaged, of another game or of a newer version', async () => {
      const slots = [damaged('1', null), damaged('2', null, SaveDamage.OtherGame), ok('3', { newer: true })]
      const page = savePage({ slots }, 'en')
      expect(lines(rowOf(page, '1'))).toStrictEqual([MENU_WORDS.saveDamaged.en])
      expect(lines(rowOf(page, '2'))).toStrictEqual([MENU_WORDS.saveOfOtherGame.en])
      expect(lines(rowOf(page, '3')).at(-1)).toBe(MENU_WORDS.saveNewer.en)
    })

    await it('says what went wrong on the card it went wrong with, above what is still there', async () => {
      const failures = new Map<SaveSlotId, SaveCardFailure>([['2', SaveWrite.Failed]])
      const page = savePage({ slots: SLOTS, failures }, 'en')
      const before = lines(rowOf(savePage({ slots: SLOTS }, 'en'), '2'))
      expect(lines(rowOf(page, '2'))).toStrictEqual([said(SAVE_FAILED_WORDS.failed), ...before])
      expect(rowOf(page, '3')).toStrictEqual(rowOf(savePage({ slots: SLOTS }, 'en'), '3'))
      expect(lines(rowOf(savePage({ slots: null, unreadable: true, failures }, 'en'), '2'))).toStrictEqual([
        said(SAVE_FAILED_WORDS.failed),
        MENU_WORDS.savesUnreadable.en,
      ])
    })

    await it('offers nothing to pick while a slot is not known or something is done to it', async () => {
      const cards = [{ slots: null }, { slots: SLOTS, busy: new Set<SaveSlotId>(['1', '2', '3']) }]
      for (const page of cards.map((known) => savePage(known, 'en'))) {
        for (const id of ['1', '2', '3']) {
          expect(rowOf(page, id)?.kind).toBe('text')
          expect(lines(rowOf(page, id))[0]).toBe(MENU_WORDS.oneMoment.en)
        }
      }
    })

    await it('keeps the cursor on a card that is being saved, and off words that stay words', async () => {
      const stops = (page: MenuPage) => page.rows.filter(isMenuStop).map(({ id }) => id)
      const busy = new Set<SaveSlotId>(['1', 'auto'])
      expect(stops(savePage({ slots: SLOTS, busy }, 'en'))).toStrictEqual(['back', '1', '2', '3'])
      expect(stops(savePage({ slots: null, unreadable: true }, 'en'))).toStrictEqual(['back'])
      expect(stops(loadPage({ slots: null }, 'en'))).toContain('auto')
      expect(stops(loadPage({ slots: [], unreadable: true }, 'en'))).toStrictEqual(['back'])
    })

    await it('is as big before the answer as with a save in it', async () => {
      const height = (page: MenuPage) => layout(page, { width: 1280, height: 720 }, 'en').rows[1].height
      expect(height(savePage({ slots: null }, 'en'))).toBe(height(savePage({ slots: [ok('1')] }, 'en')))
    })
  })

  await describe('the page a card leads to', async () => {
    await it('is none for an empty card', async () => {
      expect(cardPage(SLOTS[0], 'en')).toBe(null)
    })

    await it('asks before a save is written over, and begins on the way back', async () => {
      const page = cardPage(ok('2'), 'en')
      expect(ids(page)).toStrictEqual(['content', 'write-2', 'back'])
      expect([page?.id, page?.cursor, rowOf(page, 'content')?.kind]).toStrictEqual(['save-over', 2, 'text'])
      expect(saveChoiceOf('write-2')).toStrictEqual({ kind: 'write', slotId: '2' })
    })

    await it('names the newer version in the question, and only its answer may write over it', async () => {
      const page = cardPage(ok('2', { newer: true }), 'en')
      expect(page?.title).toStrictEqual(MENU_WORDS.saveOverNewerQuestion)
      expect(ids(page)).toStrictEqual(['content', 'write-newer-2', 'back'])
      expect(saveChoiceOf('write-newer-2')).toStrictEqual({
        kind: 'write',
        slotId: '2',
        replace: SaveWrite.HoldsNewer,
      })
    })

    await it('offers the older copy of a damaged save with its day, where there is one', async () => {
      const page = cardPage(damaged('3', header({ mapName: 'Mill' })), 'en')
      expect(ids(page)).toStrictEqual(['older-3', 'write-damaged-3', 'back'])
      expect(lines(rowOf(page, 'older-3'))).toStrictEqual(['Mill', '1 hour 5 minutes', time('en')])
      expect([page?.id, page?.cursor]).toStrictEqual(['save-damaged', 2])
      const without = cardPage(damaged('3', null), 'en')
      expect(ids(without)).toStrictEqual(['write-damaged-3', 'back'])
      expect(without?.cursor).toBe(1)
      expect(saveChoiceOf('older-3')).toStrictEqual({ kind: 'older', slotId: '3' })
      expect(saveChoiceOf('write-damaged-3')).toStrictEqual({
        kind: 'write',
        slotId: '3',
        replace: SaveWrite.HoldsDamaged,
      })
    })

    await it('has no other row that does something', async () => {
      for (const id of ['back', 'content', 'write-', 'write-9', 'older-', '2']) expect(saveChoiceOf(id)).toBe(null)
    })
  })

  await describe('the words on a card', async () => {
    await it('count hours and minutes', async () => {
      const cases: [number, string, string][] = [
        [0, 'Less than a minute', 'Unter einer Minute'],
        [MINUTE, '1 minute', '1 Minute'],
        [59 * MINUTE + 59_999, '59 minutes', '59 Minuten'],
        [HOUR, '1 hour', '1 Stunde'],
        [2 * HOUR + MINUTE, '2 hours 1 minute', '2 Stunden 1 Minute'],
      ]
      for (const [ms, en, de] of cases) expect(playTime(ms)).toStrictEqual({ en, de })
    })

    await it('write the day the way the player does, whatever the project calls the language', async () => {
      expect(said(savedTime(SAVED_AT, 'en') ?? '', 'en')).toMatch(/2026/)
      expect(said(savedTime(SAVED_AT, 'de') ?? '', 'de')).toMatch(/23\.12\.2026/)
      expect(said(savedTime(SAVED_AT, 'en-GB') ?? '', 'en-GB')).toMatch(/^23 Dec/)
      expect(said(savedTime(SAVED_AT, 'not a language') ?? '', 'not a language')).toBe(time('en'))
      expect([savedTime(null, 'en'), savedTime('yesterday', 'en')]).toStrictEqual([null, null])
    })

    await it('are shown whole on a phone and in a low picture', async () => {
      const failures = (failure: SaveCardFailure) =>
        new Map<SaveSlotId, SaveCardFailure>(SLOTS.map(({ slotId }) => [slotId, failure]))
      const long = { mapName: 'The old mill by the river', playTimeMs: 12 * HOUR + 34 * MINUTE }
      const reasons = Object.keys(SAVE_FAILED_WORDS) as SaveCardFailure[]
      const pages = [
        ...reasons.map((reason) =>
          savePage({ slots: [ok('1', long), ...SLOTS.slice(1)], failures: failures(reason) }, 'de'),
        ),
        savePage({ slots: [ok('1', { ...long, newer: true }), damaged('2', null, SaveDamage.OtherGame)] }, 'de'),
        savePage({ slots: null, unreadable: true }, 'de'),
        savePage({ slots: SLOTS, isForTestRun: true }, 'de'),
        cardPage(ok('1', { ...long, newer: true }), 'de') as MenuPage,
        cardPage(damaged('1', header(long)), 'de') as MenuPage,
      ]
      expect(reasons).toContain(SaveRefusal.Guest)
      for (const viewport of [
        { width: 360, height: 640 },
        { width: 320, height: 180 },
      ]) {
        for (const page of pages) {
          for (const lang of ['en', 'de']) {
            const drawn = layout(page, viewport, lang)
            expect(drawn.title.join(' ')).toBe(said(page.title, lang))
            page.rows.forEach((row, i) => {
              const whole = [said(row.label, lang), ...lines(row, lang)].join(' ')
              expect(
                menuRowLines(drawn.rows[i])
                  .map(({ text }) => text)
                  .join(' '),
              ).toBe(whole)
            })
          }
        }
      }
    })
  })
}

function layout(page: MenuPage, viewport: { width: number; height: number }, lang: string) {
  const rows = page.rows.map(({ label, details = [] }) => ({
    label: said(label, lang),
    details: details.map(({ text }) => ({ text: said(text, lang) })),
  }))
  return menuLayout({ viewport, ratio: 1 }, { title: said(page.title, lang), rows }, pixelAdvance)
}
