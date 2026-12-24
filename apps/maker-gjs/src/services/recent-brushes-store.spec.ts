import { describe, expect, it } from '@gjsify/unit'

import { parseRecentBrushes, type RecentBrushes, withRecentBrushes } from './recent-brushes-store.ts'

export default async () => {
  await describe('recent brushes', async () => {
    await it('come back as they were saved, per project and per tileset', async () => {
      let all = withRecentBrushes({}, '/a', 'forest', ['terrain:path', 'tile:5'])
      all = withRecentBrushes(all, '/a', 'cave', ['tile:1'])
      all = withRecentBrushes(all, '/b', 'forest', ['tile:9'])
      expect(parseRecentBrushes(JSON.stringify(all))).toStrictEqual({
        '/a': { forest: ['terrain:path', 'tile:5'], cave: ['tile:1'] },
        '/b': { forest: ['tile:9'] },
      })
    })

    await it('drops what is not a list of brushes', async () => {
      expect(parseRecentBrushes('not json')).toStrictEqual({})
      expect(parseRecentBrushes('[1]')).toStrictEqual({})
      expect(parseRecentBrushes('{"/a":{"x":[1],"y":["tile:2"]},"/b":4}')).toStrictEqual({ '/a': { y: ['tile:2'] } })
    })

    await it('forgets the project painted in least recently', async () => {
      let all: RecentBrushes = {}
      for (let i = 0; i < 32; i++) all = withRecentBrushes(all, `/p${i}`, 's', ['tile:1'])
      all = withRecentBrushes(all, '/p0', 's', ['tile:2'])
      all = withRecentBrushes(all, '/new', 's', ['tile:3'])
      expect(Object.keys(all)).toHaveLength(32)
      expect('/p0' in all).toBe(true)
      expect('/p1' in all).toBe(false)
    })
  })
}
