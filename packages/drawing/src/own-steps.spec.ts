import { describe, expect, it } from '@gjsify/unit'

import { OwnSteps } from './own-steps.ts'

export default async () => {
  await describe('the steps of one person', async () => {
    await it('go back and there again, the newest first', async () => {
      const steps = new OwnSteps({ has: (edit) => edit !== '' })
      steps.add('a-1')
      steps.add('a-2')
      expect([steps.undo(), steps.undo(), steps.undo()]).toStrictEqual(['a-2', 'a-1', null])
      expect([steps.redo(), steps.canUndo, steps.canRedo]).toStrictEqual(['a-1', true, true])
    })

    await it('are not done again behind a new one', async () => {
      const steps = new OwnSteps({ has: (edit) => edit !== '' })
      steps.add('a-1')
      steps.undo()
      steps.add('a-2')
      expect(steps.redo()).toBeNull()
      expect([steps.undo(), steps.undo()]).toStrictEqual(['a-2', null])
    })

    await it('end where an edit stays for good', async () => {
      const steps = new OwnSteps({ has: (edit) => edit === 'a-2' })
      steps.add('a-1')
      steps.add('a-2')
      steps.undo()
      expect([steps.canUndo, steps.undo()]).toStrictEqual([false, null])
    })
  })
}
