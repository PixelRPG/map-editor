/**
 * The shortcut reference must never name a key the window does not
 * bind. The dialog builds itself from `SHORTCUT_SECTIONS` and resolves
 * each row through `acceleratorFor`, so a row whose action has no
 * accelerator would silently vanish from the list rather than fail —
 * which is how "Keyboard Shortcuts" shipped greyed out in every build
 * before it was removed. These assertions make that visible instead.
 */

import { describe, expect, it } from '@gjsify/unit'

import {
  acceleratorFor,
  keysOf,
  SHORTCUT_SECTIONS,
  shortcutSections,
  takenFromGame,
  WINDOW_ACCELS,
  WINDOW_SHORTCUTS,
} from './accels.ts'
import { WINDOW_ACTION_NAMES } from './action-registry.ts'

/** `win.set-tool::pencil` names the action `set-tool`. */
function actionNameOf(detailed: string): string {
  return detailed.replace(/^win\./, '').split('::')[0]
}

export default async () => {
  await describe('WINDOW_ACCELS', async () => {
    await it('binds only actions the window registers', async () => {
      for (const [detailed] of WINDOW_ACCELS) {
        expect(WINDOW_ACTION_NAMES.includes(actionNameOf(detailed))).toBe(true)
      }
    })

    await it('never binds one accelerator to two actions', async () => {
      const seen = new Map<string, string>()
      for (const [detailed, keys] of WINDOW_ACCELS) {
        for (const key of keys) {
          expect(seen.has(key)).toBe(false)
          seen.set(key, detailed)
        }
      }
    })

    await it('gives every tool a key, so an icon-only group is still nameable', async () => {
      for (const tool of ['select', 'pencil', 'fill', 'eraser', 'eyedropper', 'object']) {
        expect(acceleratorFor(`win.set-tool::${tool}`)).not.toBe(null)
      }
    })
  })

  await describe('WINDOW_SHORTCUTS', async () => {
    await it('binds only actions the window registers', async () => {
      for (const [detailed] of WINDOW_SHORTCUTS) {
        expect(WINDOW_ACTION_NAMES.includes(actionNameOf(detailed))).toBe(true)
      }
    })

    await it('never binds one accelerator to two actions', async () => {
      const seen = new Map<string, string>()
      for (const [detailed, keys] of WINDOW_SHORTCUTS) {
        for (const key of keys) {
          expect(seen.has(key)).toBe(false)
          seen.set(key, detailed)
        }
      }
    })

    await it('never re-binds a key the application already owns globally', async () => {
      // The two tables install into different phases, so a key in both
      // would fire twice for one press — and the global one would win
      // the first round, in the capture phase.
      const global = new Set(WINDOW_ACCELS.flatMap(([, keys]) => [...keys]))
      for (const [, keys] of WINDOW_SHORTCUTS) {
        for (const key of keys) expect(global.has(key)).toBe(false)
      }
    })

    await it('keeps every key a text field uses off the application accel table', async () => {
      // A global accel fires before the focused widget is asked: a bare
      // letter there loses that letter from every entry in the app, and
      // `Escape` is taken from every popover and dialog.
      const textChords = ['<Primary>z', '<Primary><Shift>z', '<Primary>y', '<Primary>a', '<Primary>c']
      for (const [, keys] of WINDOW_ACCELS) {
        for (const key of keys) {
          expect(key.startsWith('<Primary>') || /^F\d+$/.test(key)).toBe(true)
          expect(textChords.includes(key)).toBe(false)
        }
      }
    })

    await it('opens the list of keys as every GNOME app does', async () => {
      expect(acceleratorFor('win.show-help-overlay')).toBe('<Primary>question')
    })

    await it('names the plain key where an action has one and a chord', async () => {
      expect(acceleratorFor('win.back')).toBe('Escape')
      expect(acceleratorFor('win.zoom-in')).toBe('plus')
      expect(acceleratorFor('win.set-tool::pencil')).toBe('b')
      expect(acceleratorFor('win.zoom-reset')).toBe('<Primary>0')
    })
  })

  await describe('a focused game canvas', async () => {
    await it('gives up every window key while editing', async () => {
      for (const [action] of WINDOW_SHORTCUTS) expect(takenFromGame(action, false)).toBe(true)
    })

    await it('keeps every key but back in a test run', async () => {
      for (const [action] of WINDOW_SHORTCUTS) expect(takenFromGame(action, true)).toBe(action === 'win.back')
    })
  })

  await describe('SHORTCUT_SECTIONS', async () => {
    await it('has another name for building with a friend in a game for several, and only that', async () => {
      expect(shortcutSections(false)).toBe(SHORTCUT_SECTIONS)
      const titles = (sections: typeof SHORTCUT_SECTIONS) =>
        sections.flatMap(({ items }) => items.map((row) => row.title))
      const [one, several] = [titles(SHORTCUT_SECTIONS), titles(shortcutSections(true))]
      expect(several.filter((title, i) => title !== one[i])).toStrictEqual(['Make together — share this project'])
    })

    await it('lists no row the accel table cannot resolve', async () => {
      for (const section of SHORTCUT_SECTIONS) {
        expect(section.items.length).toBeGreaterThan(0)
        for (const item of section.items) {
          expect(keysOf(item)).not.toBe(null)
        }
      }
    })

    await it('names an action the window registers on every row', async () => {
      for (const section of SHORTCUT_SECTIONS) {
        for (const item of section.items) {
          if ('action' in item) expect(WINDOW_ACTION_NAMES.includes(actionNameOf(item.action))).toBe(true)
        }
      }
    })

    await it('lists both keys of back, each with what it does', async () => {
      const keysFor = (title: string) =>
        SHORTCUT_SECTIONS.flatMap(({ items }) => [...items]).flatMap((row) =>
          row.title === title ? [keysOf(row)] : [],
        )
      const listed = [keysFor('Let go of a thing or a tool, or stop playing'), keysFor('Back')].flat()
      const bound = WINDOW_SHORTCUTS.find(([action]) => action === 'win.back')?.[1]
      expect(listed).toStrictEqual([...(bound ?? [])])
    })

    await it('has no duplicate row across sections', async () => {
      const rows = SHORTCUT_SECTIONS.flatMap((section) => section.items.map((item) => item.title))
      expect(new Set(rows).size).toBe(rows.length)
      const actions = SHORTCUT_SECTIONS.flatMap((section) =>
        section.items.flatMap((item) => ('action' in item ? [item.action] : [])),
      )
      expect(new Set(actions).size).toBe(actions.length)
    })
  })
}
