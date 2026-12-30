/** The rows of a condition on real widgets: two of them change one thing, and both stay. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'
import type { Condition, ConditionLeaf } from '@pixelrpg/engine'

/** GJS is the only target with GTK; the node target stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

type Edit = [row: string, value: string | number | boolean | null]

interface Pair {
  readonly from: ConditionLeaf
  readonly edits: [Edit, Edit]
  readonly to: ConditionLeaf
}

const PAIRS: Record<string, Pair> = {
  'an item and how many': {
    from: { type: 'has-item', itemId: '' },
    edits: [
      ['Item', 'Note'],
      ['How many', 3],
    ],
    to: { type: 'has-item', itemId: 'note', qty: 3 },
  },
  'how a number compares and with what': {
    from: { type: 'counter', flag: 'coins', op: '≥', value: 1 },
    edits: [
      ['It is', 'less than'],
      ['Number', 7],
    ],
    to: { type: 'counter', flag: 'coins', op: '<', value: 7 },
  },
  'which number and with what': {
    from: { type: 'counter', flag: 'coins', op: '≥', value: 1 },
    edits: [
      ['What', 'Stars'],
      ['Number', 7],
    ],
    to: { type: 'counter', flag: 'stars', op: '≥', value: 7 },
  },
  'which flag, and yes or no': {
    from: { type: 'flag-is', flag: 'rain', equals: true },
    edits: [
      ['What', 'Snow'],
      ['That is true', false],
    ],
    to: { type: 'flag-is', flag: 'snow', equals: false },
  },
  'who comes along, and yes or no': {
    from: { type: 'comes-along', entityId: 'ann' },
    edits: [
      ['Who', null],
      ['Comes along', false],
    ],
    to: { type: 'comes-along', entityId: '', equals: false },
  },
  'who was talked to, and yes or no': {
    from: { type: 'talked-to', entityId: 'ann' },
    edits: [
      ['Who', null],
      ['Already talked', false],
    ],
    to: { type: 'talked-to', entityId: '', equals: false },
  },
  'how many coins, and more or fewer': {
    from: { type: 'has-gold', amount: 1 },
    edits: [
      ['How many', 'fewer than'],
      ['Coins', 5],
    ],
    to: { type: 'has-gold', amount: 5, equals: false },
  },
  'how many play, and more or fewer': {
    from: { type: 'players', atLeast: 2 },
    edits: [
      ['Who plays', 'fewer than'],
      ['Number', 3],
    ],
    to: { type: 'players', atLeast: 3, equals: false },
  },
}

export default async () => {
  await describe('Two fields of one condition', async () => {
    const rig = isGjs ? await import('./pixel-probe.ts') : null
    const probe = isGjs ? await import('./condition-rows.probe.ts') : null
    if (!rig?.hasDisplay() || !probe) {
      await it.skip('needs GJS + a display: both fields stay')
      return
    }

    const after = async (from: Condition, edits: readonly Edit[]) => {
      const page = probe.openCondition(from)
      for (const [row, value] of edits) await page.set(row, value)
      return page.stored()
    }

    for (const [name, { from, edits, to }] of Object.entries(PAIRS)) {
      await it(`keep each other, whichever comes first: ${name}`, async () => {
        const [one, two] = edits
        expect(await after(from, [one, two])).toStrictEqual(to)
        expect(await after(from, [two, one])).toStrictEqual(to)
        // The last of several, so the ones before it stay as they are too.
        const other: ConditionLeaf = { type: 'has-item', itemId: 'key' }
        expect(await after({ type: 'all', of: [other, from] }, [one, two])).toStrictEqual({
          type: 'all',
          of: [other, to],
        })
        expect(await after({ type: 'not', of: from }, [two, one])).toStrictEqual({ type: 'not', of: to })
      })
    }

    await it('has no number where only two can play', async () => {
      const page = probe.openCondition({ type: 'players', atLeast: 2 }, 2)
      expect(page.titles()).toStrictEqual(['What it is about', 'Who plays'])
      await page.set('Who plays', 'only one plays')
      expect(page.stored()).toStrictEqual({ type: 'players', atLeast: 2, equals: false })
    })

    await it('says of an item that all bags count, where several can play', async () => {
      const below = (players: number) =>
        probe.openCondition({ type: 'has-item', itemId: 'key' }, players).below('How many')
      expect([below(1), below(2)]).toStrictEqual([null, 'All bags count together.'])
    })

    await it('says of coins whose purse counts, where several can play', async () => {
      const below = (players: number) => probe.openCondition({ type: 'has-gold', amount: 5 }, players).below('Coins')
      expect([below(1), below(2)]).toStrictEqual([
        null,
        'Whoever set this off needs them. For a task the fullest purse counts.',
      ])
    })

    await it('says where tasks are made in a game without any', async () => {
      const titles = probe.openCondition({ type: 'task-done', taskId: '' }).titles()
      expect(titles).toContain('Your game has no tasks yet')
      expect(titles.includes('Task')).toBe(false)
      // One that is gone can still be seen.
      expect(probe.openCondition({ type: 'task-done', taskId: 'gone' }).titles()).toContain('Task')
    })

    await it('goes back to one of an item without losing which', async () => {
      const several: Condition = { type: 'has-item', itemId: 'note', qty: 3 }
      expect(
        await after(several, [
          ['How many', 1],
          ['Item', 'Key'],
        ]),
      ).toStrictEqual({ type: 'has-item', itemId: 'key' })
    })
  })
}
