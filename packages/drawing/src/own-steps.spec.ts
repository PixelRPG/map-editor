import { describe, expect, it } from '@gjsify/unit'

import { type OwnStep, OwnSteps } from './own-steps.ts'

const step = (edit: string, ...pictures: number[]): OwnStep => ({ edit, pictures })
const names = (...steps: (OwnStep | null)[]) => steps.map((one) => one?.edit ?? null)

export default async () => {
  await describe('the steps of one person', async () => {
    await it('go back and there again, the newest first', async () => {
      const steps = new OwnSteps(() => true)
      steps.add(step('a-1', 7))
      steps.add(step('a-2', 7))
      expect(names(steps.undo([7]), steps.undo([7]), steps.undo([7]))).toStrictEqual(['a-2', 'a-1', null])
      expect(names(steps.redo([7]))).toStrictEqual(['a-1'])
      expect([steps.canUndo([7]), steps.canRedo([7])]).toStrictEqual([true, true])
    })

    await it('are not done again behind a new one', async () => {
      const steps = new OwnSteps(() => true)
      steps.add(step('a-1', 7))
      steps.undo([7])
      steps.add(step('a-2', 7))
      expect(steps.redo([7])).toBeNull()
      expect(names(steps.undo([7]), steps.undo([7]))).toStrictEqual(['a-2', null])
    })

    await it('end where an edit stays for good', async () => {
      const steps = new OwnSteps(({ edit }) => edit === 'a-2')
      steps.add(step('a-1', 7))
      steps.add(step('a-2', 7))
      steps.undo([7])
      expect([steps.canUndo([7]), steps.undo([7])]).toStrictEqual([false, null])
    })

    await it('are those of the pictures one has before oneself, and whole ones', async () => {
      const steps = new OwnSteps(() => true)
      steps.add(step('both', 1, 2))
      steps.add(step('right', 2))
      steps.add(step('elsewhere', 9))
      expect(steps.undo([1])).toStrictEqual(step('both', 1, 2))
      expect(names(steps.undo([1]), steps.undo([1, 2]), steps.undo([1, 2]))).toStrictEqual([null, 'right', null])
      steps.add(step('new', 1))
      // The new one lies over a part of the first, not over the second.
      expect(names(steps.redo([1, 2]), steps.redo([1, 2]), steps.undo([9]))).toStrictEqual(['right', null, 'elsewhere'])
    })

    await it('are gone with a picture that is another one now', async () => {
      const steps = new OwnSteps(() => true)
      steps.add(step('left', 1))
      steps.add(step('both', 1, 2))
      steps.forget([2])
      expect(names(steps.undo([1, 2]), steps.undo([1, 2]))).toStrictEqual(['left', null])
    })
  })
}
