import { describe, expect, it } from '@gjsify/unit'

import { type UndoOffer, UndoToasts } from './undo-toasts.ts'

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
}
