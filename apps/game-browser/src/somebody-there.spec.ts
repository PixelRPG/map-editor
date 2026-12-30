import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import { isSomebodyThere, whenSomebodyIsThere } from './somebody-there.ts'

/** A page that is seen or not. */
function sight() {
  const listeners = new Set<() => void>()
  return {
    hidden: false,
    listeners,
    addEventListener: (_type: string, on: unknown) => void listeners.add(on as () => void),
    removeEventListener: (_type: string, on: unknown) => void listeners.delete(on as () => void),
    comesBack() {
      this.hidden = false
      for (const on of listeners) on()
    },
  }
}

export default async () => {
  await describe('whether the app is there that a page came from', async () => {
    await it('is asked at its own address, past everything the browser keeps', async () => {
      const asked: unknown[] = []
      const ask = async (url: string, { cache }: { cache: string }) => {
        asked.push([url, cache])
        return { ok: true }
      }
      expect(await isSomebodyThere(ask)).toBe(true)
      expect(asked).toStrictEqual([['/', 'no-store']])
    })

    await it('is a no when it refuses, when nobody answers, and when that takes too long', async () => {
      expect(await isSomebodyThere(async () => ({ ok: false }))).toBe(false)
      expect(await isSomebodyThere(() => Promise.reject(new TypeError('refused')))).toBe(false)
      const never = (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('called off')))
        })
      expect(await isSomebodyThere(never, 10)).toBe(false)
    })

    await it('is asked again and again until it is, and then said once', async () => {
      const page = sight()
      let [asked, told] = [0, 0]
      whenSomebodyIsThere(
        page as unknown as Document,
        () => told++,
        async () => ++asked >= 3,
        5,
      )
      await until(() => told > 0)
      // Several times as long as between two questions.
      await new Promise((resolve) => setTimeout(resolve, 40))
      expect([asked, told]).toStrictEqual([3, 1])
      expect(page.listeners.size).toBe(0)
    })

    await it('is not asked by a page nobody sees, and at once when somebody comes back to it', async () => {
      const page = Object.assign(sight(), { hidden: true })
      let [asked, told] = [0, 0]
      const isThere = async () => ++asked > 0
      const often = whenSomebodyIsThere(page as unknown as Document, () => told++, isThere, 5)
      // Several times as long as between two questions.
      await new Promise((resolve) => setTimeout(resolve, 40))
      expect(asked).toBe(0)
      often()
      whenSomebodyIsThere(page as unknown as Document, () => told++, isThere, 60_000)
      page.comesBack()
      await until(() => told > 0)
      expect([asked, told]).toStrictEqual([1, 1])
    })

    await it('is asked once more only when there was an answer', async () => {
      const page = sight()
      let asked = 0
      const isThere = () => {
        asked++
        return new Promise<boolean>(() => {})
      }
      const stop = whenSomebodyIsThere(page as unknown as Document, () => {}, isThere, 5)
      // Several times as long as between two questions.
      await new Promise((resolve) => setTimeout(resolve, 40))
      stop()
      expect(asked).toBe(1)
    })

    await it('is not said any more to a page that went on', async () => {
      const page = sight()
      const { promise, resolve } = Promise.withResolvers<boolean>()
      let told = 0
      const stop = whenSomebodyIsThere(
        page as unknown as Document,
        () => told++,
        () => promise,
        60_000,
      )
      page.comesBack()
      stop()
      resolve(true)
      await promise
      expect(told).toBe(0)
    })
  })
}
