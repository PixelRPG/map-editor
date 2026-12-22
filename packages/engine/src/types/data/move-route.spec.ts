import { describe, expect, it } from '@gjsify/unit'
import { isMoveStep, MOVE_ROUTE_MAX_MS, MOVE_WALK_MAX_TILES, moveStepError, moveStepsError } from './move-route.ts'

export default async () => {
  await describe('MoveStep validation', async () => {
    await it('accepts each kind of step', async () => {
      expect(moveStepError({ kind: 'walk', dir: 'left', tiles: 1 })).toBe(null)
      expect(moveStepError({ kind: 'walk', dir: 'up', tiles: MOVE_WALK_MAX_TILES })).toBe(null)
      expect(moveStepError({ kind: 'face', dir: 'down' })).toBe(null)
      expect(moveStepError({ kind: 'pause', ms: 0 })).toBe(null)
      expect(moveStepError({ kind: 'pause', ms: MOVE_ROUTE_MAX_MS })).toBe(null)
    })

    await it('refuses half a step, a count outside the range and an unknown kind', async () => {
      const bad: unknown[] = [
        null,
        [],
        'walk',
        {},
        { kind: 'jump' },
        { kind: 'walk', dir: 'left' },
        { kind: 'walk', tiles: 2 },
        { kind: 'walk', dir: 'north', tiles: 2 },
        { kind: 'walk', dir: 'left', tiles: 0 },
        { kind: 'walk', dir: 'left', tiles: 1.5 },
        { kind: 'walk', dir: 'left', tiles: MOVE_WALK_MAX_TILES + 1 },
        { kind: 'face' },
        { kind: 'pause' },
        { kind: 'pause', ms: -1 },
        { kind: 'pause', ms: Number.NaN },
        { kind: 'pause', ms: MOVE_ROUTE_MAX_MS + 1 },
      ]
      for (const step of bad) expect(isMoveStep(step)).toBe(false)
    })

    await it('names the first bad step of a list', async () => {
      expect(moveStepsError([])).toBe(null)
      expect(moveStepsError('walk')).toBe('steps must be a list')
      expect(moveStepsError([{ kind: 'face', dir: 'up' }, { kind: 'pause' }])?.startsWith('step 1:')).toBe(true)
    })
  })
}
