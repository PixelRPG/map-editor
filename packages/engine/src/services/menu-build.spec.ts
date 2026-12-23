import { describe, expect, it } from '@gjsify/unit'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage } from '../types/index.ts'
import { bagPage, type PauseMenuInput, pauseMenu, quitMenu, teamPage } from './menu-build.ts'
import { menuLayout } from './menu-layout.ts'
import {
  healthAndLevel,
  MENU_WORDS,
  SAVE_FAILED_WORDS,
  SAVE_REFUSED,
  SAVE_SLOT_NAMES,
  USE_REFUSED,
} from './menu-words.ts'
import { pixelAdvance } from './pixel-font.ts'
import { SaveRefusal } from './save-refusal.ts'

const ids = ({ rows }: MenuPage) => rows.map(({ id }) => id)
const saveRow = (refusal: SaveRefusal | null) => pauseMenu({ save: { refusal } }).rows[1]

export default async () => {
  await describe('the rows of a pause', async () => {
    const cases: [PauseMenuInput | undefined, string[]][] = [
      [undefined, ['continue']],
      [{ quit: false }, ['continue']],
      [{ quit: true }, ['continue', 'quit']],
      [{ bag: false, team: false }, ['continue']],
      [{ bag: true }, ['continue', 'bag']],
      [{ team: true, quit: true }, ['continue', 'team', 'quit']],
      [{ bag: true, team: true, save: { refusal: null }, quit: true }, ['continue', 'bag', 'team', 'save', 'quit']],
      [{ save: { refusal: null } }, ['continue', 'save']],
      [{ save: { refusal: null }, quit: true }, ['continue', 'save', 'quit']],
      [{ save: { refusal: SaveRefusal.Busy }, quit: true }, ['continue', 'save', 'quit']],
    ]
    for (const [input, rows] of cases) {
      await it(`are ${rows.join(', ')} for ${JSON.stringify(input) ?? 'nothing'}`, async () => {
        const page = pauseMenu(input)
        expect(ids(page)).toStrictEqual(rows)
        expect([page.id, page.cancel, page.cursor]).toStrictEqual(['pause', 'continue', 0])
      })
    }

    await it('say why saving waits, each reason in its own words, and nothing when it can', async () => {
      expect('disabled' in saveRow(null)).toBe(false)
      const reasons = Object.values(SaveRefusal).map((refusal) => JSON.stringify(saveRow(refusal).disabled))
      expect(reasons.every((reason) => !!reason)).toBe(true)
      expect(new Set(reasons).size).toBe(reasons.length)
    })
  })

  await describe('the page of the bag', async () => {
    const things = [
      { id: 'bag-potion', label: 'Potion', kind: 'use' },
      { id: 'bag-off-stick', label: 'Take off Stick', kind: 'gear' },
      { id: 'bag-keep-shell', label: 'Shell', kind: 'keep' },
    ] as const

    await it('begins on the way back, and has a button only where there is something to do', async () => {
      const page = bagPage(things, null)
      expect(ids(page)).toStrictEqual(['back', 'bag-potion', 'bag-off-stick', 'bag-keep-shell'])
      expect([page.cursor, 'cancel' in page]).toStrictEqual([0, false])
      expect(page.rows.map(({ kind }) => kind)).toStrictEqual([undefined, undefined, undefined, 'text'])
      expect(page.rows.some(({ disabled }) => disabled)).toBe(false)
    })

    await it('says under each of those why it has to wait', async () => {
      for (const refusal of [SaveRefusal.Busy, SaveRefusal.Defeated] as const) {
        const reason = USE_REFUSED[refusal]
        const { rows } = bagPage(things, refusal)
        expect(rows.map(({ disabled }) => disabled)).toStrictEqual([undefined, reason, reason, undefined])
      }
    })

    await it('says that the bag is empty', async () => {
      const { rows } = bagPage([], SaveRefusal.Busy)
      expect(rows.slice(1)).toStrictEqual([{ id: 'empty', label: MENU_WORDS.bagEmpty, kind: 'text' }])
    })
  })

  await describe('the page of the team', async () => {
    await it('tells of each hero, and leaves out what there is not', async () => {
      const { rows, cursor } = teamPage([
        { name: 'Ana', stats: { hp: 3, maxHp: 8, level: 2 }, worn: 'Spear' },
        { name: '', worn: null },
      ])
      expect(cursor).toBe(0)
      expect(rows.slice(1)).toStrictEqual([
        {
          id: 'hero-0',
          label: 'Ana',
          kind: 'text',
          details: [{ icon: 'heart', text: healthAndLevel(3, 8, 2) }, { text: 'Spear' }],
        },
        { id: 'hero-1', label: MENU_WORDS.you, kind: 'text', details: [] },
      ])
    })
  })

  await describe('the question before the run ends', async () => {
    await it('begins on the way back, which a cancel picks too', async () => {
      const page = quitMenu()
      expect(page.rows[page.cursor].id).toBe('keep-playing')
      expect(page.cancel).toBe('keep-playing')
      expect(ids(page)).toStrictEqual(['quit', 'keep-playing'])
    })

    await it('is another page each time, so no cursor is left over', async () => {
      quitMenu().cursor = 0
      expect(quitMenu().cursor).toBe(1)
    })
  })

  await describe('the words of the menus', async () => {
    const words: LocalizedText[] = [MENU_WORDS, SAVE_REFUSED, USE_REFUSED, SAVE_SLOT_NAMES, SAVE_FAILED_WORDS].flatMap(
      (set) => Object.values(set),
    )
    await it('exist in English and German', async () => {
      for (const word of words) expect(typeof word === 'object' && !!word.en && !!word.de).toBe(true)
    })

    await it('are shown whole on a phone and in a low picture', async () => {
      for (const viewport of [
        { width: 360, height: 640 },
        { width: 320, height: 180 },
      ]) {
        for (const reason of [...Object.values(SAVE_REFUSED), ...Object.values(USE_REFUSED)] as {
          en: string
          de: string
        }[]) {
          for (const lang of ['en', 'de'] as const) {
            const page = {
              title: MENU_WORDS.paused[lang],
              rows: [{ label: MENU_WORDS.save[lang], reason: reason[lang] }],
            }
            const [row] = menuLayout({ viewport, ratio: 1 }, page, pixelAdvance).rows
            expect(row.reason.join(' ')).toBe(reason[lang])
          }
        }
      }
    })
  })
}
