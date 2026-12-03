import { describe, expect, it } from '@gjsify/unit'
import { RunToastQueue } from './run-toast-queue.ts'

export default () => {
  describe('RunToastQueue', () => {
    it('shows at once while no text box is open', () => {
      const shown: string[] = []
      new RunToastQueue((m) => shown.push(m)).push('a', false)
      expect(shown.join()).toBe('a')
    })
    it('holds toasts while the box is open and flushes them in order', () => {
      const shown: string[] = []
      const q = new RunToastQueue((m) => shown.push(m))
      q.push('a', true)
      q.push('b', true)
      expect(shown.length).toBe(0)
      q.flush()
      expect(shown.join()).toBe('a,b')
      q.flush()
      expect(shown.length).toBe(2)
    })
    it('drops held toasts when the run ends', () => {
      const shown: string[] = []
      const q = new RunToastQueue((m) => shown.push(m))
      q.push('a', true)
      q.clear()
      q.flush()
      expect(shown.length).toBe(0)
    })
  })
}
