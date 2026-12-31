import { describe, expect, it } from '@gjsify/unit'

import type { EntityDeletion } from './entity-deletion.ts'
import { ThingReports, type ThingReportsHost } from './thing-reports.ts'
import type { UndoOffer } from './undo-toasts.ts'

const gone = (...names: string[]) =>
  names.map((name) => ({ entity: { id: name, name }, wasPlayer: false })) as unknown as EntityDeletion[]

/** `inLibrary`: the page that is open. `step`: what the arrow would take back, and who came back with it. */
function setUp({ inLibrary = true, step = null as string | null } = {}) {
  const log: string[] = []
  const state = { undo: () => {} }
  const say = (kind: string) => (words: string, offer?: UndoOffer) => {
    log.push(`${kind}: ${words}`)
    if (offer) state.undo = offer.undo
  }
  const newest = step === null ? null : { kind: 'object.remove' }
  const reports = new ThingReports({
    window: null,
    store: { deletionSteps: { of: (asked: unknown) => (asked === newest && step ? gone(step) : null) } },
    toasts: {
      showDeleted: say('deleted'),
      showStroke: say('stroke'),
      showToast: say('toast'),
      showUndoToast: say('changed'),
    },
    isInLibrary: () => inLibrary,
    newestStep: () => newest,
    undoStep: () => log.push('arrow'),
    openThing: (id: string) => log.push(`open ${id}`),
    find: () => {},
  } as unknown as ThingReportsHost)
  const offer: UndoOffer = { undo: () => void log.push('undo'), left: () => 1 }
  /** Delete them, press Undo and say what happened after the message. */
  const back = (...names: string[]) => {
    reports.reportEntitiesDeleted(gone(...names), offer)
    state.undo()
    return log.slice(1)
  }
  return { reports, log, offer, back }
}

export default async () => {
  await describe('the Undo for somebody who was deleted', async () => {
    await it('opens the page they had, but no page for one of several', async () => {
      expect(setUp().back('Mia')).toStrictEqual(['undo', 'open Mia'])
      expect(setUp().back('Mia', 'Tom')).toStrictEqual(['undo'])
    })

    await it('says that they are back where one cannot see it', async () => {
      const [undo, words] = setUp({ inLibrary: false }).back('Mia')
      expect(undo).toBe('undo')
      expect(words.startsWith('toast: ') && words.includes('Mia')).toBe(true)
    })

    await it('is the arrow when that would bring them back next, and only then', async () => {
      expect(setUp({ inLibrary: false, step: 'Mia' }).back('Mia')).toStrictEqual(['arrow'])
      expect(setUp({ inLibrary: false, step: 'Tom' }).back('Mia')[0]).toBe('undo')
      expect(setUp({ inLibrary: true, step: 'Mia' }).back('Mia')[0]).toBe('undo')
    })
  })

  await describe('a change to an animation', async () => {
    await it('offers one that was cleared for longer', async () => {
      const { reports, log, offer } = setUp()
      reports.reportAnimationChange('cleared', 'walk-down', offer)
      reports.reportAnimationChange('changed', 'walk-down', offer)
      expect(log.map((words) => words.split(' “')[0])).toStrictEqual(['deleted: Cleared', 'changed: Changed'])
    })
  })
}
