import { describe, expect, it } from '@gjsify/unit'

import { STAYS_MS, UndoLife, type UndoOffer, UndoToasts } from './undo-toasts.ts'

function rig() {
  const toasts = new UndoToasts<{ dismiss(): void }>()
  const shown = new Map<string, () => void>()
  const undone: string[] = []
  return {
    toasts,
    undone,
    titles: () => [...shown.keys()],
    offer: (title: string, left: UndoOffer['left']) =>
      toasts.offer({ undo: () => void undone.push(title), left }, (press) => {
        shown.set(title, press)
        return { dismiss: () => void shown.delete(title) }
      }),
    press: (title: string) => shown.get(title)?.(),
  }
}

export default async () => {
  await describe('Undo in a toast', async () => {
    await it('takes back what its toast names, whatever else changed since', async () => {
      const { offer, press, titles, undone, toasts } = rig()
      const project = { music: 'a', flags: 1 }
      offer('music', () => project.music)
      offer('flag', () => project.flags)
      project.flags = 2
      toasts.refresh()
      expect(titles()).toStrictEqual(['music'])
      press('music')
      expect(undone).toStrictEqual(['music'])
      expect(titles()).toStrictEqual([])
    })

    await it('does nothing when the change is not there any more, even before anybody said so', async () => {
      const { offer, press, titles, undone } = rig()
      let music = 'a'
      offer('music', () => music)
      music = 'b'
      press('music')
      expect(undone).toStrictEqual([])
      expect(titles()).toStrictEqual([])
    })

    await it('runs once, although a toast stays up until it has faded', async () => {
      const { toasts } = rig()
      let count = 0
      let press = () => {}
      toasts.offer({ undo: () => void count++, left: () => 1 }, (pressed) => {
        press = pressed
        return { dismiss: () => {} }
      })
      press()
      press()
      expect(count).toBe(1)
    })

    await it('is gone with its project', async () => {
      const { offer, titles, toasts } = rig()
      offer('music', () => 1)
      toasts.clear()
      expect(titles()).toStrictEqual([])
    })

    await it('forgets a toast that closed by itself', async () => {
      const { offer, toasts } = rig()
      let reads = 0
      const toast = offer('music', () => ++reads && 'a')
      toasts.closed(toast)
      reads = 0
      toasts.refresh()
      expect(reads).toBe(0)
    })
  })
  await describe('Undo of a delete', async () => {
    const shelf = () => {
      let page = 'Mr Holm'
      let now = 0
      const waiting: { at: number; then: () => void }[] = []
      const toasts = new UndoToasts<{ dismiss(): void }>({
        page: () => page.split(' › ')[0],
        thing: () => page,
        later: (ms, then) => void waiting.push({ at: now + ms, then }),
      })
      const shown = new Set<string>()
      const undone: string[] = []
      let press = () => {}
      let version = 1
      return {
        toasts,
        shown,
        undone,
        press: () => press(),
        change: () => void version++,
        remove: (name: string, life = UndoLife.Kept) =>
          toasts.offer(
            { undo: () => void undone.push(name), left: () => version },
            (pressed) => {
              press = pressed
              shown.add(name)
              return { dismiss: () => void shown.delete(name) }
            },
            life,
          ),
        open: (next: string) => {
          page = next
          toasts.moved()
        },
        wait: (ms: number) => {
          now += ms
          for (const { then } of waiting.splice(0).filter((one) => one.at <= now || !waiting.push(one))) then()
        },
      }
    }

    await it('stays as long as the page is open that is there after the delete', async () => {
      const { remove, open, wait, shown } = shelf()
      remove('Mr Holm')
      open('People')
      wait(1000)
      wait(STAYS_MS * 30)
      expect([...shown]).toStrictEqual(['Mr Holm'])
    })

    await it('goes and comes with the page of the thing something was taken out of', async () => {
      const { remove, open, wait, shown } = shelf()
      open('People › Mia')
      remove('Hi', UndoLife.KeptByThing)
      open('People › Anna')
      wait(STAYS_MS)
      expect([...shown]).toStrictEqual([])
      open('People › Mia')
      expect([...shown]).toStrictEqual(['Hi'])
      wait(STAYS_MS * 30)
      expect([...shown]).toStrictEqual(['Hi'])
    })

    await it('stays ten seconds more on another page, and is there again on the way back', async () => {
      const { remove, open, wait, shown, press, undone } = shelf()
      remove('Mr Holm')
      open('People')
      wait(STAYS_MS * 3)
      open('Game')
      wait(STAYS_MS - 1)
      expect([...shown]).toStrictEqual(['Mr Holm'])
      wait(1)
      expect([...shown]).toStrictEqual([])
      open('People')
      expect([...shown]).toStrictEqual(['Mr Holm'])
      press()
      expect(undone).toStrictEqual(['Mr Holm'])
      expect([...shown]).toStrictEqual([])
    })

    await it('is only for a delete: the Undo of a change goes at once with the page of its thing', async () => {
      const { remove, open, wait, shown } = shelf()
      open('People › Rex')
      remove('Walk left', UndoLife.Page)
      wait(1000)
      open('People › Rex')
      expect([...shown]).toStrictEqual(['Walk left'])
      open('People › Mr Holm')
      expect([...shown]).toStrictEqual([])
      open('People › Rex')
      expect([...shown]).toStrictEqual([])
    })

    await it('does not come back once it was closed or no longer fits', async () => {
      const { remove, open, wait, shown, toasts, change } = shelf()
      const toast = remove('Mr Holm')
      wait(1000)
      toast.dismiss()
      toasts.closed(toast)
      open('Game')
      open('Mr Holm')
      expect([...shown]).toStrictEqual([])
      remove('Mrs Holm')
      wait(1000)
      open('Game')
      wait(STAYS_MS)
      change()
      toasts.refresh()
      open('Mr Holm')
      expect([...shown]).toStrictEqual([])
    })

    await it('stays ten seconds after its page was left, wherever one goes', async () => {
      const { remove, open, wait, shown } = shelf()
      remove('Mr Holm')
      wait(1000)
      open('Game')
      open('World')
      wait(STAYS_MS - 1)
      expect([...shown]).toStrictEqual(['Mr Holm'])
      wait(1)
      expect([...shown]).toStrictEqual([])
    })

    await it('stays when one is back by then', async () => {
      const { remove, open, wait, shown } = shelf()
      remove('Mr Holm')
      wait(1000)
      open('Game')
      open('Mr Holm')
      wait(STAYS_MS)
      expect([...shown]).toStrictEqual(['Mr Holm'])
    })

    await it('goes with its project at once', async () => {
      const { remove, wait, shown, toasts } = shelf()
      remove('Mr Holm')
      toasts.clear()
      expect([...shown]).toStrictEqual([])
      wait(STAYS_MS)
      expect([...shown]).toStrictEqual([])
    })
  })
}
