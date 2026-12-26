/**
 * The page of a language on real widgets: what is typed is stored when a field
 * is left and never lost, and the rows stay. Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the texts of a language on a phone', async () => {
    const probe = isGjs ? await import('./texts-page.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: storing, focus, rows')
      return
    }
    // Missing in German, in this order: Hello, the long line, Locked, the key's name.
    const opened = async (run: (texts: ReturnType<typeof probe.openTexts>) => void, count = 0) => {
      const texts = probe.openTexts(count)
      try {
        run(texts)
      } finally {
        texts.close()
      }
    }

    await it('fits 360 px, however long a word is, and opens with no keyboard', async () => {
      await opened((texts) => {
        expect(texts.words()).toStrictEqual(['', '', '', ''])
        expect(texts.leastWidth() <= 360).toBe(true)
        expect(texts.focused()).toBe(-1)
      })
    })

    await it('grows a field with its lines, at once', async () => {
      await opened((texts) => {
        const empty = texts.height(0)
        texts.type(0, 'Hallo')
        expect(empty > 0 && texts.height(0) === empty).toBe(true)
        texts.type(0, 'Hallo\ndu\n')
        const three = texts.height(0)
        expect(three > empty).toBe(true)
        texts.type(0, 'Hallo du '.repeat(40))
        expect(texts.height(0) > three).toBe(true)
      })
    })

    await it('stores a text when its field is left, and nothing when it did not change', async () => {
      await opened((texts) => {
        texts.leave(0)
        expect(texts.written).toStrictEqual([])
        texts.type(0, 'Hallo\ndu')
        texts.leave(0)
        texts.leave(0)
        expect(texts.written).toStrictEqual(['keeper'])
        expect(texts.lineOf('keeper', 0)).toStrictEqual({ en: 'Hello', de: 'Hallo\ndu' })
        expect(texts.words()).toStrictEqual(['Hallo\ndu', '', '', ''])
        expect(texts.labels().includes('3 texts missing')).toBe(true)
      })
    })

    await it('stores on Enter and goes to the next text; with Shift it is a new line', async () => {
      await opened((texts) => {
        texts.type(0, 'Hallo')
        expect(texts.enter(0, true)).toBe(false)
        expect(texts.written).toStrictEqual([])
        expect(texts.enter(0)).toBe(true)
        expect(texts.written).toStrictEqual(['keeper'])
        expect(texts.focused()).toBe(1)
      })
    })

    await it('takes a name as it is, by its button', async () => {
      await opened((texts) => {
        // The key's name is the only one here; the others are sentences.
        expect(texts.keepButtons().length).toBe(1)
        texts.keepButtons()[0].emit('clicked')
        expect(texts.words()).toStrictEqual(['', '', '', 'Key'])
        expect(texts.keepButtons().length).toBe(0)
        texts.undo(3)
        expect(texts.words()[3]).toBe('')
        expect(texts.keepButtons().length).toBe(1)
      })
    })

    await it('takes any text as it is by Ctrl+Enter and goes on, but never over what somebody typed', async () => {
      await opened((texts) => {
        expect(texts.keep(0)).toBe(true)
        expect(texts.lineOf('keeper', 0)).toStrictEqual({ en: 'Hello', de: 'Hello' })
        expect(texts.focused()).toBe(1)
        texts.type(2, 'Zu')
        texts.keep(2)
        expect(texts.lineOf('gate', 0)).toStrictEqual({ en: 'Locked', de: 'Zu' })
      })
    })

    await it('Tab walks from field to field, and Shift+Tab back', async () => {
      await opened((texts) => {
        texts.focus(0)
        texts.type(0, 'Hallo')
        expect([texts.tab(), texts.tab(), texts.tab()]).toStrictEqual([1, 2, 3])
        expect(texts.lineOf('keeper', 0)).toStrictEqual({ en: 'Hello', de: 'Hallo' })
        // The first row has an Undo by now, which is no stop either.
        expect([texts.tab(1), texts.tab(1), texts.tab(1)]).toStrictEqual([2, 1, 0])
      })
    })

    await it('leaves Ctrl+Tab to GTK, which stops at the headings too', async () => {
      await opened((texts) => {
        // Where GTK goes from there needs a drawn page.
        expect([texts.takesTab(1), texts.takesTab(1, 1), texts.takesTab(1, 4)]).toStrictEqual([true, true, false])
        expect(texts.takesTab(3)).toBe(false)
        expect(texts.headings()).toStrictEqual([true, true, true])
      })
    })

    await it('Tab reaches the rows that are not built yet', async () => {
      await opened((texts) => {
        texts.focus(0)
        const walked = Array.from({ length: 40 }, () => texts.tab())
        expect(walked).toStrictEqual(walked.map((_, at) => at + 1))
      }, 60)
    })

    await it('goes to the next one that is still missing, and to the first after the last', async () => {
      await opened((texts) => {
        texts.type(1, 'Lang')
        texts.leave(1)
        texts.type(0, 'Hallo')
        texts.enter(0)
        expect(texts.focused()).toBe(2)
        texts.type(2, '')
        texts.type(3, 'Schlüssel')
        texts.enter(3)
        expect(texts.focused()).toBe(2)
      })
    })

    await it('loses nothing when the page is closed or the window saves', async () => {
      await opened((texts) => {
        texts.type(0, 'Hallo')
        texts.page.flush()
        expect(texts.lineOf('keeper', 0)).toStrictEqual({ en: 'Hello', de: 'Hallo' })
        texts.type(2, 'Zu')
        texts.page.close()
        texts.settle()
        expect(texts.lineOf('gate', 0)).toStrictEqual({ en: 'Locked', de: 'Zu' })
        expect(texts.done).toStrictEqual(['closed'])
      })
    })

    await it('stores nothing into the next project', async () => {
      await opened((texts) => {
        texts.type(0, 'Hallo')
        texts.page.discard()
        texts.settle()
        texts.goOffScreen()
        expect(texts.written).toStrictEqual([])
        expect(texts.isOpen()).toBe(false)
      })
    })

    await it('takes back what was written, from its own row', async () => {
      await opened((texts) => {
        expect(texts.canUndo()).toBe(0)
        texts.type(2, 'Zu')
        texts.leave(2)
        texts.undo(2)
        expect(texts.lineOf('gate', 0)).toBe('Locked')
        expect(texts.words()[2]).toBe('')
      })
    })

    await it('keeps words that could not be stored in the field', async () => {
      await opened((texts) => {
        texts.type(3, 'Schlüssel')
        texts.leave(3)
        expect(texts.words()[3]).toBe('Schlüssel')
      })
    })

    await it('follows a friend in a field nobody touches, and leaves typed words alone', async () => {
      await opened((texts) => {
        const theirs = (id: string, words: string) => {
          const entity = structuredClone(texts.store.findEntity(id)) as unknown as {
            id: string
            components: { lines: unknown[] }[]
          }
          entity.components[0].lines[0] = { en: 'x', de: words }
          texts.store.upsertEntity(entity as never, 'game')
          texts.page.update()
        }
        texts.type(0, 'Hal')
        theirs('keeper', 'Moin')
        theirs('gate', 'Zu')
        expect(texts.words()).toStrictEqual(['Hal', '', 'Zu', ''])
      })
    })

    await it('leads to whose text it is, with the page out of the way', async () => {
      await opened((texts) => {
        texts.type(2, 'Zu')
        texts.follow('Gate')
        expect(texts.lineOf('gate', 0)).toStrictEqual({ en: 'Locked', de: 'Zu' })
        expect(texts.done).toStrictEqual(['closed', 'win.open-object gate'])
      })
    })

    await it('closes when the language is taken away, and keeps what was typed', async () => {
      await opened((texts) => {
        texts.type(0, 'Hallo')
        const { languages } = texts.data
        if (languages) languages.others = []
        texts.page.update()
        texts.settle()
        expect(texts.isOpen()).toBe(false)
        expect(texts.lineOf('keeper', 0)).toStrictEqual({ en: 'Hello', de: 'Hallo' })
      })
    })

    await it('shows every text after a change to all, the first ones at once', async () => {
      await opened((texts) => {
        texts.showAll()
        expect(texts.words().includes('Tschüss')).toBe(true)
        expect(texts.words().length).toBe(65)
      }, 60)
    })
  })
}
