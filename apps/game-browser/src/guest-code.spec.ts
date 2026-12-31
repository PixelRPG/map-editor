import { describe, expect, it } from '@gjsify/unit'
import { RETURN_MS } from '@pixelrpg/engine/line'

import { GuestPassKeeper, isPlaceKept } from './guest-code.ts'

const DOOR = 'k7m2x9pq'
const NOBODY = { ticket: null, seenAt: null, waiting: null }

/** What the pages of one browser share. */
function browser({ isShut = false } = {}) {
  const kept = new Map<string, string>()
  const guard = () => {
    if (isShut) throw new Error('this browser keeps nothing')
  }
  const shelf = {
    getItem: (key: string) => {
      guard()
      return kept.get(key) ?? null
    },
    setItem: (key: string, value: string) => {
      guard()
      kept.set(key, value)
    },
    removeItem: (key: string) => {
      guard()
      kept.delete(key)
    },
  }
  let pages = 0
  /** A tab, with the past it had and the address it shows. */
  const tab = (state: unknown = null) => {
    const shown: string[] = []
    const history = {
      state,
      replaceState(next: unknown, _title: string, address?: string | URL | null) {
        this.state = next
        shown.push(String(address))
      },
    }
    const load = () => new GuestPassKeeper(history, shelf, `page ${++pages}`)
    return { history, shown, load }
  }
  return { kept, tab }
}

export default async () => {
  await describe('the code a page is opened with', async () => {
    await it('is read from the address and goes out of it', async () => {
      const { shown, load } = browser().tab()
      expect(load().take({ pathname: '/K7M2X9PQ' })).toStrictEqual({ code: DOOR, ...NOBODY })
      expect(shown).toStrictEqual(['/'])
    })

    await it('is known when the page is loaded once more, and so is the place that waits', async () => {
      const { load } = browser({ isShut: true }).tab()
      const page = load()
      page.take({ pathname: '/K7M2X9PQ' })
      page.keep('mine', DOOR, 5_000)
      const pass = { code: DOOR, ticket: 'mine', seenAt: 5_000, waiting: null }
      expect(load().take({ pathname: '/' })).toStrictEqual(pass)
    })

    await it('goes with who goes back to their place, until they are in again', async () => {
      const { load } = browser().tab({ code: DOOR, ticket: 'mine' })
      const page = load()
      const waiting = { name: 'Ida', who: 'Mia', isBuilding: true }
      page.keepWaiting(waiting)
      expect(load().take({ pathname: '/' })).toStrictEqual({ code: DOOR, ticket: 'mine', seenAt: null, waiting })
      page.keep('new', DOOR)
      expect(load().take({ pathname: '/' }).waiting).toBe(null)
    })

    await it('knows that the place is still kept when they were in the run a moment ago', async () => {
      const { load } = browser().tab()
      const page = load()
      page.keep('mine', DOOR, 1_000)
      expect(isPlaceKept(load().take({ pathname: '/' }), 2_000)).toBe(true)
      page.seen(5_000)
      const pass = load().take({ pathname: '/' })
      expect(isPlaceKept(pass, 60_000)).toBe(true)
      expect(isPlaceKept(pass, 5_000 + RETURN_MS)).toBe(false)
      expect(isPlaceKept(load().take({ pathname: '/AAAABBBB' }), 60_000)).toBe(false)
      // Out for good.
      page.keep(null, DOOR)
      expect(isPlaceKept(load().take({ pathname: '/' }), 5_001)).toBe(false)
    })

    await it('of another door has no place there', async () => {
      const state = { code: DOOR, ticket: 'mine', waiting: { name: 'Ida', who: 'Mia' } }
      const { load } = browser().tab(state)
      expect(load().take({ pathname: '/AAAABBBB' })).toStrictEqual({ code: 'aaaabbbb', ...NOBODY })
    })

    await it('is asked for when there is none, or something else is in the way', async () => {
      for (const pathname of ['/', '/index.html', '/K7M2'])
        expect(browser().tab({ code: 7 }).load().take({ pathname })).toStrictEqual({ code: null, ...NOBODY })
    })
  })

  await describe('the place of somebody who closed the tab', async () => {
    const played = () => {
      const { kept, tab } = browser()
      const first = tab()
      const page = first.load()
      page.take({ pathname: '/K7M2X9PQ' })
      page.keep('mine', DOOR, 1_000)
      page.seen(11_000)
      return { kept, tab, first, page }
    }

    await it('is known in another one, with the code in the address or without', async () => {
      const { tab } = played()
      for (const pathname of ['/K7M2X9PQ', '/']) {
        const { history, shown, load } = tab()
        const pass = { code: DOOR, ticket: 'mine', seenAt: 11_000, waiting: null }
        expect(load().take({ pathname }, 12_000)).toStrictEqual(pass)
        // And there when this one is loaded anew.
        expect([history.state, shown]).toStrictEqual([pass, ['/']])
      }
    })

    await it('is no place at another door, and stays kept for its own', async () => {
      const { tab } = played()
      expect(tab().load().take({ pathname: '/AAAABBBB' }, 12_000)).toStrictEqual({ code: 'aaaabbbb', ...NOBODY })
      expect(tab().load().take({ pathname: '/' }, 12_000).ticket).toBe('mine')
    })

    await it('is gone from the browser when nobody waits any more', async () => {
      const { kept, tab } = played()
      expect(
        tab()
          .load()
          .take({ pathname: '/' }, 11_000 + RETURN_MS),
      ).toStrictEqual({ code: null, ...NOBODY })
      expect(kept.size).toBe(0)
    })

    await it('is gone from the browser when they stopped', async () => {
      const { kept, page } = played()
      page.keep(null, DOOR)
      expect(kept.size).toBe(0)
    })

    await it('goes with the page they went back to last, and the other one knows', async () => {
      const { kept, tab, page } = played()
      const other = tab().load()
      other.take({ pathname: '/' }, 12_000)
      // It has only looked.
      expect([page.isElsewhere, other.isElsewhere]).toStrictEqual([false, true])
      other.takeOver()
      expect([page.isElsewhere, other.isElsewhere]).toStrictEqual([true, false])
      // What the old one says about it does not count any more.
      page.seen(90_000)
      page.keep(null, DOOR)
      expect(tab().load().take({ pathname: '/' }, 20_000).seenAt).toBe(11_000)
      other.keep(null, DOOR)
      expect(kept.size).toBe(0)
    })

    await it('is left alone by somebody else at the same browser', async () => {
      const { tab, page } = played()
      const other = tab().load()
      other.take({ pathname: '/K7M2X9PQ' }, 11_000 + RETURN_MS)
      other.keep('theirs', DOOR, 200_000)
      expect([page.isElsewhere, other.isElsewhere]).toStrictEqual([false, false])
      page.takeOver()
      page.seen(210_000)
      expect(other.isElsewhere).toBe(false)
      expect(tab().load().take({ pathname: '/' }, 211_000).ticket).toBe('theirs')
    })

    await it('is not made up from something else on the shelf', async () => {
      const { kept, tab } = played()
      for (const text of [
        '{',
        '7',
        '{"code":"k7m2x9pq","ticket":7,"seenAt":11000}',
        '{"code":"k7m2x9pq","ticket":"x","seenAt":"11000"}',
        '{"code":"k7m2x9pq","ticket":"x"}',
      ]) {
        for (const key of kept.keys()) kept.set(key, text)
        expect(tab().load().take({ pathname: '/' }, 12_000)).toStrictEqual({ code: null, ...NOBODY })
      }
    })
  })
}
