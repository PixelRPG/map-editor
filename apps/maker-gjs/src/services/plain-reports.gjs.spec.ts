import { describe, expect, it } from '@gjsify/unit'

import { PlainReports } from './plain-reports.ts'
import type { UndoOffer } from './undo-toasts.ts'

const OFFER: UndoOffer = { undo: () => {}, left: () => 1 }

/** `said`: every message, with the kind of toast it is and whether the way back came along. */
function setUp() {
  const said: string[] = []
  const show = (kind: string) => (words: string, offer?: UndoOffer) => {
    said.push(`${kind}${offer === OFFER ? ' with Undo' : ''}: ${words}`)
  }
  const kinds = {
    showDeleted: show('deleted'),
    showStroke: show('stroke'),
    showToast: show('toast'),
    showUndoToast: show('changed'),
    showWrappingUndoToast: show('long'),
  }
  type Toasts = ConstructorParameters<typeof PlainReports>[0]
  return { reports: new PlainReports(kinds as unknown as Toasts), said }
}

export default async () => {
  await describe('the plain reports', async () => {
    await it('offer what was deleted under its name, just as somebody wrote it', async () => {
      const { reports, said } = setUp()
      reports.reportDeleted('$& Sheet', OFFER)
      reports.reportTaskRemoved('Feed the hens', OFFER)
      reports.reportSoundRemoved('Moo', OFFER)
      reports.reportItemRemoved('Milk', OFFER)
      expect(said).toStrictEqual([
        'deleted with Undo: Deleted “$& Sheet”',
        'deleted with Undo: Deleted “Feed the hens”',
        'deleted with Undo: Deleted sound “Moo”',
        'deleted with Undo: Deleted item “Milk”',
      ])
    })

    await it('count the places something is still used in, and keep the name as it is', async () => {
      const { reports, said } = setUp()
      reports.reportRoutineInUse('%d hens', 1)
      reports.reportItemInUse('Milk', 3)
      expect(said).toStrictEqual([
        'toast: “%d hens” is still used in 1 place.',
        'toast: “Milk” is still used in 3 places. See Game › Items.',
      ])
    })

    await it('say how many things came off which maps', async () => {
      const { reports, said } = setUp()
      reports.reportTakenOff({ count: 1, mapNames: ['$& Beach'], offer: OFFER })
      reports.reportTakenOff({ count: 7, mapNames: ['A', 'B', 'C', 'D', 'E'], offer: OFFER })
      expect(said).toStrictEqual([
        'deleted with Undo: Took 1 thing off “$& Beach”',
        'deleted with Undo: Took 7 things off “A” and 4 more maps',
      ])
    })

    await it('say what tiles are for the hero now', async () => {
      const { reports, said } = setUp()
      reports.reportWalls(1, 'wall', OFFER)
      reports.reportWalls(4, 'free', OFFER)
      reports.reportBridges(2, false, OFFER)
      expect(said).toStrictEqual([
        'stroke with Undo: 1 tile is a wall now',
        'stroke with Undo: 4 tiles are free to walk on now',
        'stroke with Undo: 2 tiles are no bridges any more',
      ])
    })

    await it('tell enemies from people', async () => {
      const { reports, said } = setUp()
      reports.reportSeen('enemy', OFFER)
      reports.reportSeen('npc', OFFER)
      expect(said).toStrictEqual([
        'long with Undo: Now everybody can see your enemies.',
        'long with Undo: Now everybody can see your people.',
      ])
    })
  })
}
