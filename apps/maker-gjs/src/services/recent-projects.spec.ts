import { describe, expect, it } from '@gjsify/unit'

import {
  eachFileOnce,
  markMissingRecents,
  parseRecentProjects,
  type RecentProject,
  settleRecents,
  withCurrentFacts,
} from './recent-projects.ts'

const recent = (path: string, overrides: Partial<RecentProject> = {}): RecentProject => ({
  path,
  name: path.split('/').pop() ?? path,
  caption: '',
  openedAt: 1_700_000_000_000,
  ...overrides,
})

export default async () => {
  await describe('parseRecentProjects', async () => {
    await it('keeps well-formed entries in order', async () => {
      const entries = parseRecentProjects(
        JSON.stringify([recent('/a/game-project.json'), recent('/b/game-project.json')]),
      )
      expect(entries.map((e) => e.path)).toStrictEqual(['/a/game-project.json', '/b/game-project.json'])
    })

    await it('drops entries missing a path or a name', async () => {
      const entries = parseRecentProjects(
        JSON.stringify([{ path: '/a/game-project.json' }, { name: 'nameless' }, null, recent('/c/game-project.json')]),
      )
      expect(entries.map((e) => e.path)).toStrictEqual(['/c/game-project.json'])
    })

    await it('caps the list at eight entries', async () => {
      const many = Array.from({ length: 12 }, (_, i) => recent(`/p${i}/game-project.json`))
      expect(parseRecentProjects(JSON.stringify(many))).toHaveLength(8)
    })

    await it('yields nothing for malformed or non-array JSON', async () => {
      expect(parseRecentProjects('not json')).toStrictEqual([])
      expect(parseRecentProjects('{"recents":[]}')).toStrictEqual([])
    })
  })

  await describe('withCurrentFacts', async () => {
    await it('says of a game what its files say now, not what they said when it was opened', async () => {
      const facts: Record<string, { name: string; sceneCount: number; changedAt: number }> = {
        '/a/game-project.json': { name: 'Dragon island', sceneCount: 2, changedAt: 1_800_000_000_000 },
      }
      const entries = withCurrentFacts(
        [
          recent('/a/game-project.json', { name: 'New game', sceneCount: 1 }),
          recent('/broken/game-project.json', { name: 'Forest', sceneCount: 3 }),
        ],
        (path) => facts[path] ?? null,
      )
      expect(entries.map(({ name, sceneCount, changedAt }) => [name, sceneCount, changedAt])).toStrictEqual([
        ['Dragon island', 2, 1_800_000_000_000],
        ['Forest', 3, undefined],
      ])
    })
  })

  await describe('eachFileOnce', async () => {
    await it('shows a game once that was opened in two ways, and keeps every one that is gone', async () => {
      const files: Record<string, string> = { '/a': 'inode-1', '/link-to-a': 'inode-1', '/b': 'inode-2' }
      const list = ['/a', '/gone', '/link-to-a', '/b', '/gone-too'].map((path) => recent(path))
      const kept = eachFileOnce(list, (path) => files[path] ?? null)
      expect(kept.map(({ path }) => path)).toStrictEqual(['/a', '/gone', '/b', '/gone-too'])
    })
  })

  await describe('settleRecents', async () => {
    const paths = (recents: RecentProject[]) => recents.map(({ path }) => path)

    await it('forgets a copy that is gone', async () => {
      expect(
        paths(settleRecents([recent('/new'), recent('/old'), recent('/a')], { gone: ['/old'], own: null })),
      ).toStrictEqual(['/new', '/a'])
    })

    await it('keeps a version of their own right behind the new copy, even one that had dropped off', async () => {
      const own = { path: '/own', name: 'Game', version: 1 }
      const many = ['/new', '/a', '/b', '/c', '/d', '/e', '/f', '/g'].map((path) => recent(path))
      expect(paths(settleRecents([recent('/new'), recent('/a'), recent('/own')], { gone: [], own }))).toStrictEqual([
        '/new',
        '/own',
        '/a',
      ])
      const settled = settleRecents(many, { gone: [], own })
      expect(paths(settled).slice(0, 3)).toStrictEqual(['/new', '/own', '/a'])
      expect(settled).toHaveLength(8)
    })
  })

  await describe('markMissingRecents', async () => {
    await it('flags every entry whose project file is gone', async () => {
      // The welcome view used to fire a MapPreview load per entry and log
      // a full FetchError stack trace for each vanished one — five for a
      // moved checkout, on every visit. Nothing checked first; this is
      // the check.
      const entries = markMissingRecents(
        [recent('/here/game-project.json'), recent('/moved/game-project.json')],
        (path) => path === '/here/game-project.json',
      )
      expect(entries.map((e) => e.missing)).toStrictEqual([false, true])
    })

    await it('keeps missing entries in the list rather than dropping them', async () => {
      // Deliberate: the path may be an unmounted drive. A greyed-out row
      // is recoverable, a deleted bookmark is not.
      const entries = markMissingRecents([recent('/gone/game-project.json')], () => false)
      expect(entries).toHaveLength(1)
      expect(entries[0].path).toBe('/gone/game-project.json')
    })

    await it('marks the copies from shared sessions', async () => {
      const entries = markMissingRecents(
        [recent('/shared/abc/game-project.json'), recent('/mine/game-project.json')],
        () => true,
        (path) => path.startsWith('/shared/'),
      )
      expect(entries.map(({ shared }) => shared)).toStrictEqual([true, false])
    })

    await it('carries the stored fields through untouched', async () => {
      const [entry] = markMissingRecents(
        [recent('/a/game-project.json', { caption: 'A demo', sceneCount: 3 })],
        () => true,
      )
      expect(entry.caption).toBe('A demo')
      expect(entry.sceneCount).toBe(3)
      expect(entry.missing).toBe(false)
    })
  })
}
