import { describe, expect, it } from '@gjsify/unit'

import { buildGameCheckup, type CheckupSeverity } from '../game-checkup.model.ts'
import type { StartAnswer } from '../reach/start-shut-in.ts'
import { ALL_WRONG } from './all-wrong.fixture.ts'

type Input = Parameters<typeof buildGameCheckup>[0]

/** The severity of each block of rows, and in it the kinds from top to bottom; several of one kind in a row are told once. */
function blocks(input: Input): (readonly [CheckupSeverity, readonly string[]])[] {
  const found: [CheckupSeverity, string[]][] = []
  for (const { severity, fact } of buildGameCheckup(input)) {
    if (found.at(-1)?.[0] !== severity) found.push([severity, []])
    const kinds = found.at(-1)?.[1]
    if (kinds?.at(-1) !== fact.kind) kinds?.push(fact.kind)
  }
  return found
}

export default async () => {
  await describe('the order of the Checkup', async () => {
    await it('is the same for whoever works through it: problems, hints, and what is no fault', async () => {
      expect(blocks(ALL_WRONG)).toStrictEqual([
        [
          'problem',
          [
            ...['no-hero', 'no-end', 'held-gate', 'map-parts-unread', 'entries-unread'],
            ...['door-goes-nowhere', 'more-doors', 'leads-beyond', 'arrives-in-wall', 'walled-in'],
            ...['picture-missing', 'pieces-unread', 'buildings-unread', 'hard-to-read', 'silent', 'silent-here'],
            ...['beyond-map', 'enemy-unseen', 'person-unseen', 'picture-gone', 'task-lost-ref', 'task-never-done'],
            ...['more-tasks-never-done', 'round-and-round'],
          ],
        ],
        [
          'hint',
          [
            ...['starts-in-wall', 'stays-shut', 'gone-too-early', 'held-gate', 'alone-no-end', 'arrives-in-wall'],
            ...['walled-in', 'hero-cannot-fight', 'hero-holds-nothing', 'player-cannot-fight', 'old-bridges'],
            ...['half-enemy'],
            ...['half-enemy-here', 'out-of-reach', 'on-wall', 'without-words', 'empty-line', 'never-lifted'],
            ...['gold-in-vain', 'asks-for-gold', 'seen-at-start', 'system-off', 'round-and-round', 'unfinished'],
            ...['item-nobody-gives', 'more-items-nobody-gives', 'too-few-keys', 'more-too-few-keys'],
            ...['asks-for-nobody', 'asks-for-absent', 'waits-in-vain', 'asks-for-too-many', 'asks-for-gone-task'],
            ...[
              'asks-for-gone-answer',
              'needs-gone-thing',
              'never-happens',
              'never-its-turn',
              'two-starts',
              'no-stops',
            ],
            ...['more-no-stops', 'things-gone', 'tiles-gone', 'ground-holes', 'texts-missing', 'map-unreachable'],
            ...['more-unreachable', 'maps-apart'],
          ],
        ],
        ['note', ['left-to-do']],
      ])
    })

    await it('begins with the start, and then the maps that did not open', async () => {
      const missingMaps = [{ mapId: 'attic', name: 'Attic', file: 'attic.json' }]
      const ways = [{ mapId: 'yard', placementId: 'way', owner: { kind: 'thing', id: 'way' } as const }]
      const start: StartAnswer = { why: 'shut-in', mapId: 'yard', start: null, isOfDoors: true, ways }
      const [[, problems]] = blocks({ ...ALL_WRONG, startMapId: null, missingMaps, start })
      expect(problems.slice(0, 7)).toStrictEqual([
        ...['no-hero', 'no-start-map', 'start-shut-in', 'no-end', 'held-gate', 'map-missing', 'map-parts-unread'],
      ])
    })

    await it('has "no end yet" below the rest, and "Ready to play" above it', async () => {
      const noEnd = { row: { id: 'no-end', fact: { kind: 'no-end-yet' }, severity: 'note', link: null } } as const
      const notes = ['note', ['no-end-yet', 'left-to-do']]
      expect(blocks({ ...ALL_WRONG, noEnd }).at(-1)).toStrictEqual(notes)
      const ready = { playerActorId: 'anna', startMapId: 'yard', maps: [{ id: 'yard' }], left: ALL_WRONG.left, noEnd }
      expect(blocks(ready)).toStrictEqual([['ready', ['ready']], notes])
    })
  })
}
