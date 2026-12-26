import { describe, expect, it } from '@gjsify/unit'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { SoundKind } from '../types/data/SoundEntry.ts'
import { pauseMenu } from './menu-build.ts'
import { menuLayout, menuLineWidth, menuRowLines } from './menu-layout.ts'
import {
  languageOfRow,
  languagePage,
  optionRows,
  type OptionsInput,
  optionsPage,
  steppedOption,
  VOLUME_STEPS,
} from './options-menu.ts'
import { OPTION_WORDS } from './options-words.ts'
import { pixelAdvance } from './pixel-font.ts'
import { PLAYER_OPTION_DEFAULTS, type PlayerOptionValues } from './player-options.ts'

const TWO = { default: 'en', others: ['de'] }
const BOTH: ReadonlySet<SoundKind> = new Set(['music', 'sfx'])
const given = (over: Partial<PlayerOptionValues> = {}) => ({ ...PLAYER_OPTION_DEFAULTS, ...over })
const ids = (input: Partial<OptionsInput>) => optionRows({ options: given(), ...input }).map(({ id }) => id)
const level = (volumeMusic: number) => {
  const row = optionRows({ options: given({ volumeMusic }), sounds: BOTH }).find(({ id }) => id === 'music')
  return row?.value && 'level' in row.value ? row.value.level : null
}

export default async () => {
  await describe('the rows of the options', async () => {
    await it('are there only where they do something', async () => {
      expect(ids({})).toStrictEqual(['letters'])
      expect(ids({ languages: { default: 'de', others: [] } })).toStrictEqual(['letters'])
      expect(ids({ languages: TWO })).toStrictEqual(['language', 'letters'])
      expect(ids({ touch: true })).toStrictEqual(['letters', 'buttons'])
      expect(ids({ sounds: BOTH })).toStrictEqual(['letters', 'sound', 'volume', 'music', 'effects', 'captions'])
      expect(ids({ sounds: new Set(['music']) })).toStrictEqual(['letters', 'sound', 'volume', 'music'])
      expect(ids({ sounds: new Set(['sfx']) })).toStrictEqual(['letters', 'sound', 'volume', 'effects', 'captions'])
    })

    await it('leave out the volumes while the sound is off, and keep the words for it', async () => {
      expect(ids({ sounds: BOTH, options: given({ muted: true }) })).toStrictEqual(['letters', 'sound', 'captions'])
    })

    await it('begin with the way back, on a page the pause leads to', async () => {
      const page = optionsPage({ options: given(), touch: true })
      expect([page.id, page.cursor, page.rows[0].id]).toStrictEqual(['options', 0, 'back'])
      const pause = pauseMenu({ team: true, save: { refusal: null }, options: true, quit: true })
      expect(pause.rows.map(({ id }) => id)).toStrictEqual(['continue', 'team', 'save', 'options', 'quit'])
    })
  })

  await describe('a volume', async () => {
    await it('goes in steps and stops at both ends', async () => {
      let options = given({ volumeMaster: 0 })
      expect(steppedOption(options, 'volume', -1)).toBe(null)
      const seen: number[] = []
      for (let i = 0; i < VOLUME_STEPS; i++) {
        options = { ...options, ...steppedOption(options, 'volume', 1) }
        seen.push(options.volumeMaster)
      }
      expect(seen).toStrictEqual([0.2, 0.4, 0.6, 0.8, 1])
      expect(steppedOption(options, 'volume', 1)).toBe(null)
      expect(steppedOption(options, 'volume', -1)).toStrictEqual({ volumeMaster: 0.8 })
    })

    await it('changes what is seen by one with every press, from any value a host keeps', async () => {
      for (let volumeMusic = 0; volumeMusic <= 1; volumeMusic += 0.01) {
        const shown = level(volumeMusic)!
        for (const by of [-1, 1] as const) {
          const next = steppedOption(given({ volumeMusic }), 'music', by)
          if (next) expect(level(next.volumeMusic!)).toBe(shown + by)
          else expect(shown).toBe(by < 0 ? 0 : VOLUME_STEPS)
        }
      }
    })

    await it('shows none only for silence and all only for all', async () => {
      expect([0, 0.01, 0.6, 0.99, 1].map(level)).toStrictEqual([0, 1, 3, 4, 5])
    })
  })

  await describe('a choice of two', async () => {
    await it('is the other one after a press to either side', async () => {
      for (const by of [-1, 1] as const) {
        expect(steppedOption(given(), 'sound', by)).toStrictEqual({ muted: true })
        expect(steppedOption(given({ cueVisible: true }), 'captions', by)).toStrictEqual({ cueVisible: false })
        expect(steppedOption(given(), 'letters', by)).toStrictEqual({ largeLetters: true })
        expect(steppedOption(given({ largeLetters: true }), 'letters', by)).toStrictEqual({ largeLetters: false })
        expect(steppedOption(given(), 'buttons', by)).toStrictEqual({ handed: 'left' })
        expect(steppedOption(given({ handed: 'left' }), 'buttons', by)).toStrictEqual({ handed: 'right' })
        expect(steppedOption(given(), 'back', by)).toBe(null)
      }
    })
  })

  await describe('the list of languages', async () => {
    const marks = (gameLanguage: string) => {
      const [, ...rows] = languagePage(given({ gameLanguage }), { default: 'en', others: ['de', 'fr'] }).rows
      return rows.map(({ label, details }) => [label, ...(details ?? []).map(({ text }) => text)])
    }
    const { chosen, ownLanguage } = OPTION_WORDS

    await it('names each in itself, and marks the chosen and the project’s own', async () => {
      expect(marks('de')).toStrictEqual([['English', ownLanguage], ['Deutsch', chosen], ['Français']])
      expect(marks('')).toStrictEqual([['English', chosen, ownLanguage], ['Deutsch'], ['Français']])
    })

    await it('marks the default for a language the project does not have', async () => {
      expect(marks('it')).toStrictEqual(marks(''))
    })

    await it('marks the language of the device until one is chosen', async () => {
      const german = { gameLanguage: '', deviceLanguages: ['de-AT'] }
      const chosenRows = languagePage(german, TWO).rows.filter(({ details }) =>
        details?.some(({ text }) => text === chosen),
      )
      expect(chosenRows.map(({ label }) => label)).toStrictEqual(['Deutsch'])
    })

    await it('stands for a language by each row but the way back', async () => {
      const [back, , german] = languagePage(given(), TWO).rows
      expect(languageOfRow(back.id)).toBe(null)
      expect(languageOfRow(german.id)).toStrictEqual({ gameLanguage: 'de' })
    })
  })

  await describe('the words of the options', async () => {
    await it('exist in English and German, and fit a phone and a low picture', async () => {
      for (const word of Object.values(OPTION_WORDS) as LocalizedText[]) {
        expect(typeof word === 'object' && !!word.en && !!word.de).toBe(true)
      }
      const { rows } = optionsPage({ options: given(), languages: TWO, sounds: BOTH, touch: true })
      for (const viewport of [
        { width: 360, height: 640 },
        { width: 320, height: 180 },
      ]) {
        for (const lang of ['en', 'de'] as const) {
          const say = (text: LocalizedText) => (typeof text === 'string' ? text : text[lang])
          const words = rows.map(({ label, value }) => ({
            label: say(label),
            value: value && ('text' in value ? { text: say(value.text) } : value),
          }))
          const layout = menuLayout({ viewport, ratio: 1 }, { rows: words }, pixelAdvance)
          layout.rows.forEach((row, i) => {
            expect(row.label.join(' ')).toBe(words[i].label)
            expect(menuRowLines(row).filter(({ value }) => value).length).toBe(words[i].value ? 1 : 0)
            for (const line of menuRowLines(row)) {
              expect(menuLineWidth(line, pixelAdvance) <= layout.list.width / layout.k).toBe(true)
            }
          })
        }
      }
    })
  })
}
