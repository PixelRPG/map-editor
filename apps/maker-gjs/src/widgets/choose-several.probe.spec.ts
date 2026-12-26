/** Several rows of the Library chosen at once, on both pages alike. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('choosing several', async () => {
    const probe = isGjs ? await import('./choose-several.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display')
      return
    }
    const { openToChoose, CTRL, SHIFT, SPACE, ESCAPE, A } = probe

    for (const page of ['things', 'characters'] as const) {
      await it(`${page}: nothing is new for who does not look for it`, async () => {
        const list = openToChoose(page)
        expect([list.isOn(), list.newIsSeen(), list.marked()]).toStrictEqual([false, true, ['Hero']])
        for (const [key, held] of [
          [SPACE, 0],
          [ESCAPE, 0],
          [A, CTRL],
        ])
          expect(list.key('Guard 3', key, held)).toBe(false)
        expect(list.isOn()).toBe(false)
        list.close()
      })

      await it(`${page}: begins from the menu, goes on with plain presses, and opens nobody meanwhile`, async () => {
        const list = openToChoose(page)
        expect(list.hasMenu('Guard 5')).toBe(true)
        list.closeMenu()
        list.menu('Guard 3')
        expect([list.isOn(), list.newIsSeen(), list.says()]).toStrictEqual([true, false, ['1 chosen']])
        list.key('Guard 5', SPACE)
        expect(list.marked()).toStrictEqual(['Guard 3', 'Guard 5'])
        list.key('Guard 3', SPACE)
        expect([list.chosen(), list.open()]).toStrictEqual([['Guard 5'], 'Guard 5'])
        // Its entries are for one row.
        expect([list.hasMenu('Guard 5'), list.chosen()]).toStrictEqual([false, ['Guard 5']])
        list.close()
      })

      await it(`${page}: ends with Escape, with another page and with another game, and marks the open one again`, async () => {
        const list = openToChoose(page)
        const ends = { Escape: () => list.key('Guard 3', ESCAPE), 'another game': list.openAnother, page: list.leave }
        for (const [how, end] of Object.entries(ends)) {
          list.menu('Guard 3')
          expect([how, list.isOn()]).toStrictEqual([how, true])
          await end()
          expect([how, list.isOn(), list.newIsSeen(), list.chosen()]).toStrictEqual([how, false, true, []])
          if (how !== 'page') expect([how, list.marked()]).toStrictEqual([how, ['Hero']])
        }
        list.close()
      })

      await it(`${page}: reaches with Shift, and takes all a search has left with Ctrl+A`, async () => {
        const list = openToChoose(page)
        list.key('Guard 2', SPACE, CTRL)
        list.key('Guard 5', SPACE, SHIFT)
        expect(list.chosen()).toStrictEqual(['Guard 2', 'Guard 3', 'Guard 4', 'Guard 5'])
        list.look('hero')
        expect(list.says()).toStrictEqual(['4 chosen', '4 of them not in this list'])
        list.look('guard')
        list.key('Guard 1', A, CTRL)
        expect(list.says()).toStrictEqual(['12 chosen'])
        list.close()
      })

      await it(`${page}: offers what all of them have, and says where they differ`, async () => {
        const list = openToChoose(page)
        list.menu('Guard 1')
        list.key('Guard 2', SPACE)
        expect(list.offers()).toStrictEqual(['Picture all the same', 'Speed 2', 'Delete'])
        list.key('Guard 3', SPACE)
        expect(list.offers()).toStrictEqual(['Picture all the same', 'Speed different', 'Delete'])
        list.press('speed')
        expect(await list.answerSpeed(5)).toBe('Now they are different: 2 · 4')
        expect(list.told).toStrictEqual([['movement', 3, { type: 'movement', tilesPerSec: 5 }]])
        list.key('Guard 12', SPACE)
        expect(list.offers()).toStrictEqual(['Picture all the same', 'Delete'])
        list.close()
      })

      await it(`${page}: does not delete the hero, and lets go of who is gone`, async () => {
        const list = openToChoose(page)
        list.menu('Hero')
        list.key('Guard 2', SPACE)
        list.key('Guard 3', SPACE)
        expect(list.says()[1]).toBe('You play “Hero”. Leave it out to delete the others.')
        expect(list.offers().at(-1)).toBe('(Delete)')
        list.key('Hero', SPACE)
        list.press('delete')
        expect(list.told).toStrictEqual([['delete', 'Guard 2', 'Guard 3']])
        list.keep('Hero', 'Guard 1', 'Guard 3')
        expect([list.says(), list.marked()]).toStrictEqual([['1 chosen'], ['Guard 3']])
        list.keep('Hero', 'Guard 1')
        expect([list.isOn(), list.marked()]).toStrictEqual([false, ['Hero']])
        list.close()
      })
    }
  })
}
