import { describe, expect, it } from '@gjsify/unit'
import type { CharacterAnimation } from '@pixelrpg/engine'

import { AnimationDraft } from './animation-draft.ts'

const walk = (): CharacterAnimation => ({
  id: 'walk-down',
  frames: [
    { spriteId: 6, duration: 200 },
    { spriteId: 7, duration: 100 },
    { spriteId: 8, duration: 400 },
  ],
  loop: false,
})
const ids = (draft: AnimationDraft) => draft.frames.map((frame) => frame.spriteId)

/** Every way to change the list, each on a fresh draft with the middle picture selected. */
const EDITS: Record<string, (draft: AnimationDraft) => boolean> = {
  append: (d) => d.append(9),
  insert: (d) => d.insert(1, 9),
  remove: (d) => d.remove(),
  move: (d) => d.move(1, 0),
  setDuration: (d) => d.setDuration(1, 350),
  'nudge longer': (d) => d.nudge(1, 1),
  'nudge shorter': (d) => d.nudge(1, -1),
  setAllDurations: (d) => d.setAllDurations(150),
}

export default async () => {
  await describe('AnimationDraft', async () => {
    await it('starts on the first picture, and on none when there is none', async () => {
      expect(new AnimationDraft(walk()).selected).toBe(0)
      expect(new AnimationDraft().selected).toBe(-1)
      expect(new AnimationDraft().selectedFrame).toBeNull()
    })

    await it('selecting never changes the list and is not an undo step', async () => {
      const draft = new AnimationDraft(walk())
      for (const index of [2, 1, 1, 0]) draft.select(index)
      expect([...draft.frames]).toStrictEqual(walk().frames)
      expect(draft.canUndo).toBe(false)
    })

    await it('ignores a picture that is not there', async () => {
      const draft = new AnimationDraft(walk())
      expect(draft.select(3)).toBe(false)
      expect(draft.select(-1)).toBe(false)
      expect(draft.selected).toBe(0)
    })

    for (const [name, edit] of Object.entries(EDITS)) {
      await it(`takes "${name}" back, with its selection`, async () => {
        const draft = new AnimationDraft(walk())
        draft.select(1)
        expect(edit(draft)).toBe(true)
        expect(JSON.stringify(draft.frames)).not.toBe(JSON.stringify(walk().frames))
        expect(draft.undo()).toBe(true)
        expect([...draft.frames]).toStrictEqual(walk().frames)
        expect(draft.selected).toBe(1)
        expect(draft.undo()).toBe(false)
      })
    }

    await it('leaves no undo step for an edit that changes nothing', async () => {
      const draft = new AnimationDraft(walk())
      expect(draft.move(0, 0)).toBe(false)
      expect(draft.move(0, 1)).toBe(false)
      expect(draft.move(7, 0)).toBe(false)
      expect(draft.setDuration(0, 200)).toBe(false)
      expect(draft.setDuration(7, 300)).toBe(false)
      expect(draft.nudge(7, 1)).toBe(false)
      expect(new AnimationDraft().remove()).toBe(false)
      expect(new AnimationDraft().setAllDurations(100)).toBe(false)
      expect(draft.canUndo).toBe(false)
    })

    await it('takes several changes back one by one', async () => {
      const draft = new AnimationDraft(walk())
      draft.remove()
      draft.append(9)
      expect(ids(draft)).toStrictEqual([7, 8, 9])
      draft.undo()
      expect(ids(draft)).toStrictEqual([7, 8])
      draft.undo()
      expect(ids(draft)).toStrictEqual([6, 7, 8])
    })

    await it('selects what was added', async () => {
      const draft = new AnimationDraft(walk())
      draft.append(9)
      expect(draft.selected).toBe(3)
      draft.insert(1, 5, 300)
      expect(draft.selected).toBe(1)
      expect(draft.selectedFrame).toStrictEqual({ spriteId: 5, duration: 300 })
    })

    await it('selects the next picture after a removal, the last one at the end', async () => {
      const draft = new AnimationDraft(walk())
      draft.select(1)
      draft.remove()
      expect(draft.selectedFrame?.spriteId).toBe(8)
      draft.remove()
      expect(draft.selectedFrame?.spriteId).toBe(6)
      draft.remove()
      expect(draft.selected).toBe(-1)
    })

    await it('keeps a moved picture selected, both ways', async () => {
      const draft = new AnimationDraft(walk())
      draft.move(0, 3)
      expect(ids(draft)).toStrictEqual([7, 8, 6])
      expect(draft.selected).toBe(2)
      draft.move(2, 0)
      expect(ids(draft)).toStrictEqual([6, 7, 8])
      expect(draft.selected).toBe(0)
    })

    await it('keeps times inside the range, and stops at its ends', async () => {
      const draft = new AnimationDraft(walk())
      draft.setDuration(0, 9)
      expect(draft.durations[0]).toBe(50)
      expect(draft.nudge(0, -1)).toBe(false)
      draft.setDuration(2, 99999)
      expect(draft.durations[2]).toBe(2000)
      expect(draft.nudge(2, 1)).toBe(false)
    })

    await it('makes one undo step of one turned dial, and a step of each tap', async () => {
      const draft = new AnimationDraft(walk())
      for (const ms of [210, 220, 230]) draft.setDuration(0, ms)
      draft.setDuration(1, 110)
      draft.undo()
      expect(draft.durations).toStrictEqual([230, 100, 400])
      draft.undo()
      expect(draft.durations).toStrictEqual([200, 100, 400])
      draft.nudge(0, 1)
      draft.nudge(0, 1)
      draft.undo()
      expect(draft.durations[0]).toBe(250)
    })

    await it('saves the same bytes when nothing was changed', async () => {
      const draft = new AnimationDraft(walk())
      draft.select(2)
      expect(JSON.stringify(draft.build('walk-down'))).toBe(JSON.stringify(walk()))
      draft.nudge(2, 1)
      draft.undo()
      expect(JSON.stringify(draft.build('walk-down'))).toBe(JSON.stringify(walk()))
    })

    await it('never writes into the animation it was opened on', async () => {
      const source = walk()
      const draft = new AnimationDraft(source)
      draft.nudge(0, 1)
      draft.build('walk-down').frames[1].duration = 1
      draft.remove()
      expect(source).toStrictEqual(walk())
      expect(draft.durations).toStrictEqual([100, 400])
    })
  })
}
