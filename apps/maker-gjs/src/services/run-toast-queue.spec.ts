import { describe, expect, it } from '@gjsify/unit'
import { RunToastQueue } from './run-toast-queue.ts'

/** A toast stands until it is dismissed. */
const into = (shown: string[]) => (message: string) => {
  shown.push(message)
  return { dismiss: () => void shown.splice(shown.indexOf(message), 1) }
}

export default async () => {
  await describe('RunToastQueue', async () => {
    await it('shows at once while no text box is open', async () => {
      const shown: string[] = []
      new RunToastQueue(into(shown)).push('a', false)
      expect(shown.join()).toBe('a')
    })
    await it('holds toasts while the box is open and flushes them in order', async () => {
      const shown: string[] = []
      const q = new RunToastQueue(into(shown))
      q.push('a', true)
      q.push('b', true)
      expect(shown.length).toBe(0)
      q.flush()
      expect(shown.join()).toBe('a,b')
      q.flush()
      expect(shown.length).toBe(2)
    })
    await it('shows the same words once, however often they are said', async () => {
      const shown: string[] = []
      const q = new RunToastQueue(into(shown))
      for (const message of ['a', 'b', 'a', 'a']) q.push(message, false)
      expect(shown.join()).toBe('b,a')
    })
    await it('holds a toast with something to do like the others', async () => {
      const shown: string[] = []
      const q = new RunToastQueue(into([]))
      q.push('a', true, into(shown))
      expect(shown.length).toBe(0)
      q.flush()
      expect(shown.join()).toBe('a')
      q.clear()
      expect(shown.length).toBe(0)
    })
    await it('drops held toasts when the run ends', async () => {
      const shown: string[] = []
      const q = new RunToastQueue(into(shown))
      q.push('a', true)
      q.clear()
      q.flush()
      expect(shown.length).toBe(0)
    })
    await it('takes away what it has shown when the run ends', async () => {
      const shown: string[] = []
      const q = new RunToastQueue(into(shown))
      q.push('a', false)
      q.push('b', true)
      q.flush()
      q.clear()
      expect(shown.length).toBe(0)
    })
  })
}
