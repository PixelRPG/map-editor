import { describe, expect, it } from '@gjsify/unit'

import { type FindPlace, FindReturn } from './find-return.ts'

function app(start: FindPlace) {
  let here = start
  const way = new FindReturn<string>(() => here)
  return {
    way,
    go(place: FindPlace) {
      here = place
      way.moved()
    },
  }
}

export default async () => {
  await describe('the way back from Find', async () => {
    await it('leads to where one searched, once', async () => {
      const { way, go } = app({ view: 'game' })
      way.goes('the game page', { view: 'map', id: 'harbour' })
      go({ view: 'map', id: 'harbour' })
      expect(way.isOpen).toBe(true)
      expect(way.take()).toBe('the game page')
      expect(way.take()).toBe(null)
    })

    await it('waits for a map that is still loading', async () => {
      const { way, go } = app({ view: 'map', id: 'island' })
      way.goes('the island', { view: 'map', id: 'harbour' })
      go({ view: 'map', id: 'island' })
      expect([way.isOpen, way.hasWay]).toStrictEqual([false, true])
      go({ view: 'map', id: 'harbour' })
      expect(way.isOpen).toBe(true)
    })

    await it('ends when the person goes on by themselves', async () => {
      const { way, go } = app({ view: 'world' })
      way.goes('the world', { view: 'library', id: 'tom' })
      go({ view: 'library', id: 'tom' })
      go({ view: 'library', id: 'mia' })
      go({ view: 'library', id: 'tom' })
      expect(way.take()).toBe(null)
    })

    await it('leads back through two searches', async () => {
      const { way, go } = app({ view: 'world' })
      way.goes('the world', { view: 'map', id: 'harbour' })
      go({ view: 'map', id: 'harbour' })
      way.goes('the harbour', { view: 'game' })
      go({ view: 'game' })
      expect(way.take()).toBe('the harbour')
      go({ view: 'world' })
      go({ view: 'map', id: 'harbour' })
      expect(way.take()).toBe('the world')
    })
  })
}
