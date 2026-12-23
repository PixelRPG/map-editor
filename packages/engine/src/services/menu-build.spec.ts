import { describe, expect, it } from '@gjsify/unit'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { MenuPage } from '../types/index.ts'
import { type PauseMenuInput, pauseMenu, quitMenu } from './menu-build.ts'
import { menuLayout } from './menu-layout.ts'
import { MENU_WORDS, SAVE_REFUSED } from './menu-words.ts'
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
    const words: LocalizedText[] = [...Object.values(MENU_WORDS), ...Object.values(SAVE_REFUSED)]
    await it('exist in English and German', async () => {
      for (const word of words) expect(typeof word === 'object' && !!word.en && !!word.de).toBe(true)
    })

    await it('are shown whole on a phone and in a low picture', async () => {
      for (const viewport of [
        { width: 360, height: 640 },
        { width: 320, height: 180 },
      ]) {
        for (const reason of Object.values(SAVE_REFUSED) as { en: string; de: string }[]) {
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
