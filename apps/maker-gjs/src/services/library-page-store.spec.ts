import { describe, expect, it } from '@gjsify/unit'

import { type LibraryPages, parseLibraryPages, withLibraryPage } from './library-page-store.ts'

export default async () => {
  await describe('the Library page last used', async () => {
    await it('comes back for each game, and a page nobody knows does not', async () => {
      const all = withLibraryPage(withLibraryPage({}, '/a', 'graphics'), '/b', 'things')
      expect(parseLibraryPages(JSON.stringify({ ...all, '/c': 'cast', '/d': 4 }))).toStrictEqual({
        '/a': 'graphics',
        '/b': 'things',
      })
      expect(parseLibraryPages('[1]')).toStrictEqual({})
      expect(parseLibraryPages('no json')).toStrictEqual({})
    })

    await it('is forgotten for the game used least recently', async () => {
      let all: LibraryPages = {}
      for (let i = 0; i < 32; i++) all = withLibraryPage(all, `/p${i}`, 'things')
      all = withLibraryPage(withLibraryPage(all, '/p0', 'characters'), '/new', 'things')
      expect(Object.keys(all)).toHaveLength(32)
      expect(all['/p0']).toBe('characters')
      expect('/p1' in all).toBe(false)
    })
  })
}
