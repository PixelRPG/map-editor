import { describe, expect, it } from '@gjsify/unit'
import type { MoveStep } from '@pixelrpg/engine'
import {
  addMoveStep,
  duplicateMoveStep,
  type MoveAction,
  moveProblems,
  openAfterOutsideEdit,
  pauseChoices,
  setMoveTarget,
  WAY_SHOWN,
  type WayWords,
  wayText,
} from './move-route.model.ts'

const WORDS: WayWords = {
  walk: (dir, tiles) => `${tiles} ${dir}`,
  face: (dir) => `look ${dir}`,
  pause: 'wait',
  more: (count) => `${count} more`,
}

const walk = (dir: 'up' | 'down' | 'left', tiles = 1): MoveStep => ({ kind: 'walk', dir, tiles })

const action = (patch: Partial<MoveAction> = {}): MoveAction => ({
  id: 'w',
  type: 'move-route',
  target: 'placement',
  targetPlacementId: 'p',
  steps: [walk('up')],
  ...patch,
})

const thing = (mapId: string, walks?: boolean) => ({
  value: 'p',
  label: 'Guard',
  mapId,
  mapName: mapId,
  tileX: 0,
  tileY: 0,
  ...(walks === undefined ? {} : { walks }),
})

export default async () => {
  await describe('move route model', async () => {
    await it('lengthens the last walk in the same direction', async () => {
      expect(addMoveStep([walk('up', 2)], walk('up'))).toStrictEqual([walk('up', 3)])
      expect(addMoveStep([walk('up', 2)], walk('left'))).toStrictEqual([walk('up', 2), walk('left')])
      expect(addMoveStep([walk('up', 20)], walk('up'))).toStrictEqual([walk('up', 20), walk('up')])
      const pause: MoveStep = { kind: 'pause', ms: 600 }
      expect(addMoveStep([pause], pause)).toStrictEqual([pause, pause])
    })

    await it('copies a step next to itself', async () => {
      expect(duplicateMoveStep([walk('up'), walk('left')], 0)).toStrictEqual([walk('up'), walk('up'), walk('left')])
    })

    await it('keeps rows open only where an outside edit surely left them on their step', async () => {
      const before = [walk('up'), walk('left'), walk('up')]
      const open = [false, true, false]
      expect(openAfterOutsideEdit(before, [walk('up'), walk('left', 3), walk('up')], open)).toStrictEqual(open)
      expect(openAfterOutsideEdit(before, [walk('down'), ...before], open)).toStrictEqual([])
      expect(openAfterOutsideEdit(before, before.slice(1), open)).toStrictEqual([])
      expect(openAfterOutsideEdit(before, [walk('left'), walk('up'), walk('up')], open)).toStrictEqual([])
    })

    await it('says the way with arrow and word, and counts what it leaves out', async () => {
      const steps: MoveStep[] = [walk('up', 2), walk('left'), { kind: 'face', dir: 'down' }, { kind: 'pause', ms: 5 }]
      expect(wayText(steps, WORDS)).toBe('↑ 2 up, ← 1 left, ↓ look down, wait')
      expect(wayText([], WORDS)).toBe('')
      const long = Array.from({ length: WAY_SHOWN + 3 }, () => walk('up'))
      expect(wayText(long, WORDS).endsWith('↑ 1 up, 3 more')).toBe(true)
    })

    await it('keeps a pause of its own as it is', async () => {
      const own = pauseChoices(1234)
      expect(own.choices[own.selected]).toStrictEqual({ key: 'other', value: 1234 })
      expect(pauseChoices(600).choices[pauseChoices(600).selected].key).toBe('moment')
    })

    await it('drops the picked thing with the kind of walker, and keeps absent fields absent', async () => {
      expect(setMoveTarget(action(), 'player')).toStrictEqual({
        id: 'w',
        type: 'move-route',
        target: 'player',
        steps: [walk('up')],
      })
      expect(setMoveTarget(setMoveTarget(action(), 'this'), 'placement').targetPlacementId).toBe('')
    })

    await it('names what a run would skip', async () => {
      const on = (mapId: string, walks?: boolean) => ({ placements: [thing(mapId, walks)], currentMapId: 'm' })
      expect(moveProblems(action(), on('m', true))).toStrictEqual([])
      expect(moveProblems(action(), { placements: [] })).toStrictEqual(['removed'])
      expect(moveProblems(action(), on('other', true))).toStrictEqual(['other-map'])
      expect(moveProblems(action(), on('m', false))).toStrictEqual(['thing-cannot-walk'])
      expect(moveProblems(action(), on('m'))).toStrictEqual([])
      expect(moveProblems(action({ steps: [] }), on('m', false))).toStrictEqual(['thing-cannot-walk', 'no-steps'])
    })

    await it('warns about "this thing" only where the editor knows it cannot walk', async () => {
      const own = action({ target: 'this' })
      expect(moveProblems(own, { ownerWalks: false })).toStrictEqual(['self-cannot-walk'])
      expect(moveProblems(own, { ownerWalks: true })).toStrictEqual([])
      expect(moveProblems(own, {})).toStrictEqual([])
    })

    await it('without a current map warns only when no copy can walk', async () => {
      const copies = [thing('a', false), thing('b', true)]
      expect(moveProblems(action(), { placements: copies })).toStrictEqual([])
    })
  })
}
