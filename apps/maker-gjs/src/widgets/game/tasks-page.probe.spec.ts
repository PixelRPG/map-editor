/**
 * Game › Tasks and a task's page on real widgets: they fit a narrow phone in
 * German, and an emptied title is never stored. Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('Game › Tasks on a phone', async () => {
    const probe = isGjs ? await import('./tasks-page.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: width in German, the title')
      return
    }
    const tasks = probe.openTasks()

    await it('lists the tasks within 360 px in German', async () => {
      const { width, words } = tasks.listWidth()
      expect(words.includes('Aufgabe hinzufügen')).toBe(true)
      expect(width <= 360).toBe(true)
    })

    await it('shows a task’s page within 360 px in German', async () => {
      const { width, words } = tasks.pageWidth()
      expect(words.includes('Was als Nächstes zu tun ist')).toBe(true)
      expect(words.includes('Aufgabe löschen')).toBe(true)
      expect(width <= 360).toBe(true)
    })

    await it('shows a name with & and < in the hint and in the condition', async () => {
      expect(tasks.showsName('Tom & Jerry <3') >= 2).toBe(true)
    })

    await it('opens with the focus in no entry', async () => {
      expect(tasks.focusInEntry()).toBe(false)
    })

    await it('says when a page was closed', async () => {
      const before = tasks.left.length
      tasks.focusInEntry()
      expect(tasks.left.slice(before)).toStrictEqual(['lantern'])
    })

    await it('offers an item first, then a talk, and among the flags the task’s own', async () => {
      expect(tasks.newTask()).toStrictEqual({
        kinds: ['Has an item', 'Talked to somebody', 'A task is done'],
        selected: 0,
        flag: { type: 'flag-is', flag: 'crown-done', equals: true },
      })
    })

    await it('keeps the note above the list in its place after "Turn on", until the page is left', async () => {
      expect(tasks.noteAcrossTurningOn()).toStrictEqual([true, true, false])
    })

    await it('says how to tick a task off only while nothing in the game does it', async () => {
      expect(tasks.saysWhatToDoNext(['lantern'])).toBe(true)
      expect(tasks.saysWhatToDoNext([])).toBe(false)
    })

    await it('keeps the title it had when it is left empty', async () => {
      expect(tasks.emptyTitleAndClose()).toStrictEqual([])
    })

    await it('closes the page of a task that is deleted', async () => {
      expect(tasks.deleteWhileOpen().isOpen).toBe(false)
    })
    tasks.close()
  })
}
