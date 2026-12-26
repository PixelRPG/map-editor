import { describe, expect, it } from '@gjsify/unit'

import type { RecentProjectEntry } from './recent-projects.ts'
import { buildWelcomeRecents, markNamesakes, normaliseJoinCode } from './welcome-model.ts'

function entry(overrides: Partial<RecentProjectEntry> & { name: string }): RecentProjectEntry {
  return {
    path: `/home/p/games/${overrides.name}/game-project.json`,
    caption: 'a description',
    openedAt: 1_000,
    missing: false,
    shared: false,
    own: true,
    ...overrides,
  }
}

export default async () => {
  await describe('buildWelcomeRecents', async () => {
    await it('has no Continue card without recents', async () => {
      const built = buildWelcomeRecents([], 4)
      expect(built.continueProject).toBeNull()
      expect(built.rows.length).toBe(0)
      expect(built.missingCount).toBe(0)
    })

    await it('promotes the newest present entry and never repeats it below', async () => {
      const built = buildWelcomeRecents([entry({ name: 'alpha' }), entry({ name: 'beta' })], 4)
      expect(built.continueProject?.name).toBe('alpha')
      expect(built.rows.length).toBe(1)
      expect(built.rows[0].name).toBe('beta')
    })

    await it('skips missing entries and counts them for the Tidy-up row', async () => {
      const built = buildWelcomeRecents(
        [entry({ name: 'gone', missing: true }), entry({ name: 'alpha' }), entry({ name: 'lost', missing: true })],
        4,
      )
      expect(built.continueProject?.name).toBe('alpha')
      expect(built.rows.length).toBe(0)
      expect(built.missingCount).toBe(2)
    })

    await it('has a row, and never the big card, for a game that is gone but was kept as it used to be', async () => {
      const gone = entry({ name: 'gone', missing: true, earlier: true })
      const built = buildWelcomeRecents([gone, entry({ name: 'alpha' })], 4)
      expect(built.continueProject?.name).toBe('alpha')
      expect(built.rows.map(({ name }) => name)).toStrictEqual(['gone'])
      expect(built.missingCount).toBe(0)
      expect(buildWelcomeRecents([gone], 4).continueProject).toBeNull()
    })

    await it('caps the rows below the card at maxRows', async () => {
      const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      const built = buildWelcomeRecents(
        names.map((name) => entry({ name })),
        4,
      )
      expect(built.continueProject?.name).toBe('a')
      expect(built.rows.length).toBe(4)
      expect(built.rows[3].name).toBe('e')
    })

    await it('treats a zero or negative cap as no rows', async () => {
      const built = buildWelcomeRecents([entry({ name: 'a' }), entry({ name: 'b' })], 0)
      expect(built.continueProject?.name).toBe('a')
      expect(built.rows.length).toBe(0)
    })
  })

  await describe('the way to all games', async () => {
    const recents = ['a', 'b', 'c'].map((name) => entry({ name }))

    await it('is not in the way while every game is on the first screen', async () => {
      expect(buildWelcomeRecents(recents, 4, 3).allCount).toBe(0)
      expect(buildWelcomeRecents([], 4, 0).allCount).toBe(0)
    })

    await it('is there as soon as one is not, also when the list has forgotten all', async () => {
      expect(buildWelcomeRecents(recents, 4, 4).allCount).toBe(4)
      expect(buildWelcomeRecents(recents, 1, 3).allCount).toBe(3)
      expect(buildWelcomeRecents([], 4, 1).allCount).toBe(1)
    })
  })

  await describe('markNamesakes', async () => {
    const marks = (...games: Parameters<typeof entry>[0][]) =>
      markNamesakes(games.map((game) => entry(game))).map(({ namesake }) => namesake === true)

    await it('marks the games that are called the same, and only those', async () => {
      expect(marks({ name: 'Forest' }, { name: 'Cave' }, { name: 'Forest' })).toStrictEqual([true, false, true])
    })

    await it('knows a version of one’s own by its number', async () => {
      const meadow = { name: 'Meadow', shared: true }
      expect(marks(meadow, { ...meadow, ownVersion: 1 }, { ...meadow, ownVersion: 2 })).toStrictEqual([
        false,
        false,
        false,
      ])
      expect(marks({ ...meadow, ownVersion: 1 }, { ...meadow, ownVersion: 1 })).toStrictEqual([true, true])
    })

    await it('never shows the folder: a renamed game keeps the one it was made in', async () => {
      const path = '/games/New game 2/game-project.json'
      const [, second] = markNamesakes([entry({ name: 'Pirates' }), entry({ name: 'Pirates', path })])
      expect(second.caption).toBe('a description')
    })
  })

  await describe('normaliseJoinCode', async () => {
    await it('accepts a bare code', async () => {
      expect(normaliseJoinCode('abc123')).toBe('abc123')
      expect(normaliseJoinCode('  room-7_B  ')).toBe('room-7_B')
    })

    await it('accepts a full pixelrpg join URL', async () => {
      expect(normaliseJoinCode('pixelrpg://join/room-42')).toBe('room-42')
    })

    await it('strips the punctuation a paste drags along', async () => {
      expect(normaliseJoinCode('<abc123>')).toBe('abc123')
    })

    await it('rejects empty and unusable input', async () => {
      expect(normaliseJoinCode('')).toBeNull()
      expect(normaliseJoinCode('   ')).toBeNull()
      expect(normaliseJoinCode('has spaces')).toBeNull()
      expect(normaliseJoinCode('pixelrpg://host/room-42')).toBeNull()
    })
  })
}
