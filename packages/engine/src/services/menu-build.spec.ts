import { describe, expect, it } from '@gjsify/unit'
import { Keys } from 'excalibur'
import { type LocalizedText, resolveText } from '../types/data/LocalizedText.ts'
import type { TaskData } from '../types/data/TaskData.ts'
import type { MenuPage } from '../types/index.ts'
import { bagPage, type PauseMenuInput, pauseMenu, quitMenu, stopMenu, tasksPage, teamPage } from './menu-build.ts'
import { menuLayout, menuRowsShown } from './menu-layout.ts'
import {
  healthAndLevel,
  lastSaved,
  MENU_WORDS,
  SAVE_FAILED_WORDS,
  SAVE_REFUSED,
  saveRefusedWords,
  SAVE_SLOT_NAMES,
  USE_REFUSED,
} from './menu-words.ts'
import { KEY_OF_VERB, KEY_WORDS, KEYS_BY_PART, keysPage } from './key-words.ts'
import { OPTION_WORDS } from './options-words.ts'
import { pixelAdvance } from './pixel-font.ts'
import { SaveRefusal, type Somebody } from './save-refusal.ts'
import { type KeyboardPart, KEYS_OF_PART } from '../utils/seats.ts'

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
      [{ team: true, tasks: true, save: { refusal: null } }, ['continue', 'team', 'tasks', 'save']],
      [{ save: { refusal: null }, load: true, quit: true }, ['continue', 'save', 'load', 'quit']],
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

    await it('name the key where there is a keyboard, under the row it picks', async () => {
      expect(pauseMenu({ keys: true, quit: true }).rows.map(({ details }) => details)).toStrictEqual([
        [{ text: MENU_WORDS.pauseKey }],
        undefined,
        undefined,
      ])
      expect(ids(pauseMenu({ keys: true, quit: true }))).toStrictEqual(['continue', 'keys', 'quit'])
      expect('details' in pauseMenu({ quit: true }).rows[0]).toBe(false)
    })

    await it('switch the whole screen on and off where the host can, before the keys and the way out', async () => {
      const rowsOf = (fullScreen?: boolean) => pauseMenu({ options: true, keys: true, quit: true, fullScreen }).rows
      expect(rowsOf().map(({ id }) => id)).toStrictEqual(['continue', 'options', 'keys', 'quit'])
      expect(rowsOf(false).map(({ id }) => id)).toStrictEqual(['continue', 'options', 'full-screen', 'keys', 'quit'])
      const { fullScreen: label, on, off } = OPTION_WORDS
      expect(rowsOf(false)[2]).toStrictEqual({ id: 'full-screen', label, value: { text: off } })
      expect(rowsOf(true)[2].value).toStrictEqual({ text: on })
    })

    await it('is a menu and no pause in a run another device leads', async () => {
      expect(pauseMenu().title).toBe(MENU_WORDS.paused)
      const over = pauseMenu({ isOverRun: true })
      expect([over.title, over.cancel, ids(over)]).toStrictEqual([MENU_WORDS.menu, 'continue', ['continue']])
    })

    await it('say why saving waits, each reason in its own words, and nothing when it can', async () => {
      expect('disabled' in saveRow(null)).toBe(false)
      const reasons = Object.values(SaveRefusal).map((refusal) => JSON.stringify(saveRow(refusal).disabled))
      expect(reasons.every((reason) => !!reason)).toBe(true)
      expect(new Set(reasons).size).toBe(reasons.length)
    })
  })

  await describe('the page of the tasks', async () => {
    const task = (id: string, note?: string): TaskData => ({ id, title: id, note, doneWhen: { flag: id } })

    await it('says under an open one what its author wrote, and under a done one that it is done', async () => {
      const page = tasksPage([
        { task: task('lantern', 'Look near the pond.'), isDone: false },
        { task: task('boat'), isDone: false },
        { task: task('keeper', 'He is at the door.'), isDone: true },
      ])
      expect(ids(page)).toStrictEqual(['back', 'task-lantern', 'task-boat', 'task-keeper'])
      expect(page.rows.map(({ details }) => details)).toStrictEqual([
        undefined,
        [{ text: 'Look near the pond.' }],
        [],
        [{ icon: 'done', text: { en: 'Done', de: 'Erledigt' } }],
      ])
      expect(page.rows.slice(1).every(({ kind }) => kind === 'text')).toBe(true)
    })

    await it('says so when there is nothing to do', async () => {
      expect(tasksPage([]).rows.map(({ label }) => label)).toStrictEqual([MENU_WORDS.back, MENU_WORDS.tasksEmpty])
    })

    await it('has a way to every one of twenty', async () => {
      const page = tasksPage(Array.from({ length: 20 }, (_, i) => ({ task: task(`t${i}`, 'A note.'), isDone: i > 12 })))
      const words = (value: unknown) => resolveText(value as LocalizedText, 'de', 'en')
      const layout = menuLayout(
        { viewport: { width: 360, height: 640 }, ratio: 1 },
        {
          title: words(page.title),
          rows: page.rows.map(({ label, details = [] }) => ({
            label: words(label),
            details: details.map(({ icon, text }) => ({ icon, text: words(text) })),
          })),
        },
        pixelAdvance,
      )
      expect(layout.lastFirst > 0).toBe(true)
      expect(layout.lastFirst + menuRowsShown(layout, layout.lastFirst)).toBe(21)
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

    await it('has the gold of a player among several before everything else, and is not empty with it', async () => {
      const of = { playerId: 'player-2', number: 2 }
      expect(ids(bagPage(things, null, of, 1))).toStrictEqual(['back', 'purse', ...things.map(({ id }) => id)])
      expect(ids(bagPage([], null, of, 5))).toStrictEqual(['back', 'purse'])
      expect(ids(bagPage([], null, of, 0))).toStrictEqual(['back', 'purse', 'empty'])
      expect(ids(bagPage([], null, of))).toStrictEqual(['back', 'empty'])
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

    await it('is a team only with two or more', async () => {
      const ana = { name: 'Ana', worn: null }
      expect(teamPage([ana]).title).toStrictEqual(MENU_WORDS.you)
      expect(teamPage([ana], ['Ben']).title).toStrictEqual(MENU_WORDS.team)
      const rowOf = (alone: boolean) => pauseMenu({ team: true, alone }).rows[1].label
      expect([rowOf(true), rowOf(false)]).toStrictEqual([MENU_WORDS.you, MENU_WORDS.team])
    })

    await it('names who comes along after the heroes, also somebody without a name', async () => {
      const last = (...friends: string[]) => teamPage([{ name: 'Ana', worn: null }], friends).rows.slice(2)
      expect(last()).toStrictEqual([])
      expect(last('Ben', '')).toStrictEqual([
        { id: 'friend-0', label: 'Ben', kind: 'text', details: [{ text: MENU_WORDS.comesAlong }] },
        { id: 'friend-1', label: MENU_WORDS.aFriend, kind: 'text', details: [] },
      ])
    })
  })

  await describe('the question before somebody leaves the run of another device', async () => {
    await it('begins on the way back and says what stays, to whoever has something to leave', async () => {
      const [plays, watches] = [stopMenu(true), stopMenu(false)]
      expect([ids(plays), ids(watches)]).toStrictEqual([
        ['things', 'quit', 'keep-playing'],
        ['quit', 'keep-playing'],
      ])
      for (const page of [plays, watches])
        expect([page.rows[page.cursor].id, page.cancel]).toStrictEqual(['keep-playing', 'keep-playing'])
      expect([plays.rows[0].label, plays.rows[0].kind]).toStrictEqual([MENU_WORDS.thingsStay, 'text'])
    })

    await it('is shown whole on a phone and in a low picture', async () => {
      for (const viewport of [
        { width: 360, height: 640 },
        { width: 640, height: 360 },
      ]) {
        for (const lang of ['en', 'de'] as const) {
          const say = (text: LocalizedText | undefined) => resolveText(text, lang, 'en')
          const { title, rows } = stopMenu(true)
          const words = { title: say(title), rows: rows.map(({ label, kind }) => ({ label: say(label), kind })) }
          const layout = menuLayout({ viewport, ratio: 1 }, words, pixelAdvance)
          expect(layout.lastFirst).toBe(0)
          expect(layout.rows[0].label.join(' ')).toBe(MENU_WORDS.thingsStay[lang])
        }
      }
    })
  })

  await describe('the question before the run ends', async () => {
    await it('begins on the way back, which a cancel picks too', async () => {
      const page = quitMenu()
      expect(page.rows[page.cursor].id).toBe('keep-playing')
      expect(page.cancel).toBe('keep-playing')
      expect(ids(page)).toStrictEqual(['quit', 'keep-playing'])
    })

    await it('offers to save first where that works, and says why not where it does not', async () => {
      const page = quitMenu({ refusal: null, sinceSaveMs: null })
      expect(ids(page)).toStrictEqual(['saving', 'quit', 'save-first', 'keep-playing'])
      expect([page.rows[0].kind, page.rows[page.cursor].id]).toStrictEqual(['text', 'keep-playing'])
      const refused = quitMenu({ refusal: SaveRefusal.Busy, sinceSaveMs: 0 })
      expect(ids(refused)).toStrictEqual(['saving', 'quit', 'keep-playing'])
      expect(refused.rows[0].label).toStrictEqual(SAVE_REFUSED[SaveRefusal.Busy])
      expect(refused.rows[refused.cursor].id).toBe('keep-playing')
    })

    await it('has no "Quit" where the one of the pause was, whatever rows that has', async () => {
      const laidOut = (page: MenuPage, viewport: { width: number; height: number }) => {
        const words = (text: LocalizedText | undefined) => resolveText(text, 'de', 'en')
        const rows = page.rows.map(({ label, disabled }) => ({
          label: words(label),
          reason: disabled && words(disabled),
        }))
        const layout = menuLayout({ viewport, ratio: 1 }, { title: words(page.title), rows }, pixelAdvance)
        const { top, height } = layout.rows[page.rows.findIndex(({ id }) => id === 'quit')]
        const from = layout.list.y + top * layout.k
        return { from, to: from + height * layout.k, fits: layout.lastFirst === 0 }
      }
      const who = { number: 2, name: 'Alexandra-Marie' }
      for (const viewport of [
        { width: 360, height: 640 },
        { width: 1280, height: 720 },
      ]) {
        for (const refusal of [
          null,
          SaveRefusal.Busy,
          SaveRefusal.Defeated,
          SaveRefusal.Elsewhere,
          SaveRefusal.Away,
        ] as const) {
          for (const [bag, team] of [
            [false, false],
            [true, false],
            [true, true],
          ]) {
            const before = laidOut(pauseMenu({ bag, team, save: { refusal, who }, quit: true }), viewport)
            const after = laidOut(quitMenu({ refusal, who, sinceSaveMs: null }), viewport)
            expect([before.fits, after.fits]).toStrictEqual([true, true])
            expect(after.to <= before.from || after.from >= before.to).toBe(true)
          }
        }
      }
    })

    await it('is another page each time, so no cursor is left over', async () => {
      quitMenu().cursor = 0
      expect(quitMenu().cursor).toBe(1)
    })
  })

  await describe('the page of the keys', async () => {
    await it('lists what this game has buttons for, each with a key that does it', async () => {
      expect(ids(keysPage(['attack', 'action']))).toStrictEqual(['back', 'walk', 'action', 'attack', 'pause'])
      expect(ids(keysPage(['action']))).toStrictEqual(['back', 'walk', 'action', 'pause'])
      const [back, ...keys] = keysPage(['attack', 'action']).rows
      expect(back.kind).toBe(undefined)
      for (const { kind, details } of keys) expect([kind, details?.length]).toStrictEqual(['text', 1])
    })

    await it('names the keys of each half when two share the keyboard', async () => {
      const saidBy = (parts: readonly KeyboardPart[]) =>
        keysPage(['attack', 'action'], parts).rows.map(({ details }) =>
          details?.map(({ text }) => (text as { en: string }).en),
        )
      expect(saidBy(['right', 'left'])).toStrictEqual([
        undefined,
        ['On the left: W A S D', 'On the right: Arrow keys'],
        ['On the left: F', 'On the right: Enter'],
        ['On the left: R', 'On the right: L'],
        ['P'],
      ])
      expect(saidBy(['right'])[1]).toStrictEqual(['On the right: Arrow keys'])
    })

    await it('names keys that do it', async () => {
      const named: Readonly<Record<string, Keys>> = {
        Space: Keys.Space,
        X: Keys.X,
        F: Keys.F,
        R: Keys.R,
        Enter: Keys.Enter,
        L: Keys.L,
      }
      for (const part of ['whole', 'left', 'right'] as const) {
        for (const verb of ['action', 'attack'] as const) {
          const { en } = KEYS_BY_PART[part][verb] as { en: string }
          expect(KEYS_OF_PART[part][verb].includes(named[en])).toBe(true)
        }
      }
    })

    for (const parts of [['whole'], ['left', 'right']] as const)
      await it(`is shown whole on a small desktop window, in both languages: ${parts}`, async () => {
        for (const lang of ['en', 'de'] as const) {
          const { title, rows } = keysPage(['attack', 'action'], parts)
          const say = (text: LocalizedText | undefined) => (text as { en: string; de: string })[lang]
          const page = {
            title: say(title),
            rows: rows.map(({ label, details, kind }) => ({
              label: say(label),
              kind,
              details: details?.map(({ text }) => ({ text: say(text) })),
            })),
          }
          const layout = menuLayout({ viewport: { width: 1280, height: 720 }, ratio: 1 }, page, pixelAdvance)
          expect(layout.rows.length).toBe(5)
        }
      })
  })

  await describe('the words of the menus', async () => {
    const words: LocalizedText[] = [
      MENU_WORDS,
      KEY_WORDS,
      KEY_OF_VERB,
      KEYS_BY_PART.left,
      KEYS_BY_PART.right,
      SAVE_REFUSED,
      saveRefusedWords,
      USE_REFUSED,
      SAVE_SLOT_NAMES,
      SAVE_FAILED_WORDS,
    ].flatMap((set) => Object.values(set))
    await it('exist in English and German', async () => {
      for (const word of words) expect(typeof word === 'object' && !!word.en && !!word.de).toBe(true)
    })

    await it('name who is away, by the name of their device or the number in their ring', async () => {
      const said = (who?: Somebody) => Object.values(saveRefusedWords(SaveRefusal.Away, who) as object)
      const begins = (who?: Somebody) => said(who).map((words: string) => words.split(/ (?:is|ist) /)[0])
      expect(begins({ number: 2, name: 'Ben' })).toStrictEqual(['Ben', 'Ben'])
      expect(begins({ number: 3 })).toStrictEqual(['Player 3', 'Nummer 3'])
      expect(begins()).toStrictEqual(['Somebody', 'Jemand'])
      expect(saveRefusedWords(SaveRefusal.Busy, { number: 2 })).toStrictEqual(SAVE_REFUSED[SaveRefusal.Busy])
    })

    await it('say how long ago the run was saved', async () => {
      const minute = 60_000
      const cases: [number | null, string, string][] = [
        [null, 'Not saved yet', 'Noch nicht gespeichert'],
        [-minute, 'Saved just now', 'Gerade eben gespeichert'],
        [59_999, 'Saved just now', 'Gerade eben gespeichert'],
        [minute, 'Saved 1 minute ago', 'Vor 1 Minute gespeichert'],
        [5 * minute, 'Saved 5 minutes ago', 'Vor 5 Minuten gespeichert'],
        [60 * minute, 'Saved 1 hour ago', 'Vor 1 Stunde gespeichert'],
        [150 * minute, 'Saved 2 hours ago', 'Vor 2 Stunden gespeichert'],
        [24 * 60 * minute - 1, 'Saved 23 hours ago', 'Vor 23 Stunden gespeichert'],
        [24 * 60 * minute, 'Saved 1 day ago', 'Vor 1 Tag gespeichert'],
        [80 * 60 * minute, 'Saved 3 days ago', 'Vor 3 Tagen gespeichert'],
      ]
      for (const [since, en, de] of cases) expect(lastSaved(since)).toStrictEqual({ en, de })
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
