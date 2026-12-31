/**
 * Directional animations are one motion, so every direction of an action
 * must run at the same pace. A hero once had a `walk-left` of 130 ms frames
 * while the other three walk directions used 200 ms, and visibly
 * sped up when turning left. This loads every `kind: character` sprite-set
 * shipped under games/<id>/spritesets/ and pins the invariant: all directions
 * of one action share a frame count and a total duration.
 */

import { readdirSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import type { SpriteSetData } from '../types/data/index.ts'
import { read } from '../utils/shipped-game.fixture.ts'

const DIRECTIONS = ['up', 'down', 'left', 'right'] as const

/** Every `kind: character` sprite-set of a shipped game. */
function figuresOf(game: string): SpriteSetData[] {
  // The suites run in the folder of their package.
  const files = readdirSync(`../../games/${game}/spritesets`).filter((file) => file.endsWith('.json'))
  return files
    .map((file) => read<SpriteSetData>(`${game}/spritesets/${file}`))
    .filter(({ kind }) => kind === 'character')
}

interface Motion {
  frames: number
  duration: number
}

/** `walk-left` → `walk`; an id without a direction suffix is its own action. */
function actionOf(id: string): string {
  for (const direction of DIRECTIONS) {
    const suffix = `-${direction}`
    if (id.endsWith(suffix)) return id.slice(0, -suffix.length)
  }
  return id
}

function motionOf(animation: { frames: readonly { duration: number }[] }): Motion {
  return {
    frames: animation.frames.length,
    duration: animation.frames.reduce((total, frame) => total + frame.duration, 0),
  }
}

export default async () => {
  await describe('character animation directions agree', async () => {
    const figures = ['blank-starter', 'harvest'].flatMap((game) => figuresOf(game).map((figure) => ({ game, figure })))

    await it('looks at the figures of both games', async () => {
      expect(figures.length).toBeGreaterThan(30)
    })

    for (const { game, figure } of figures) {
      await it(`${game}/${figure.id}: each action's directions share frame count and total duration`, async () => {
        const byAction = new Map<string, Map<string, Motion>>()
        for (const animation of figure.characterAnimations ?? []) {
          const action = actionOf(animation.id)
          const variants = byAction.get(action) ?? new Map<string, Motion>()
          variants.set(animation.id, motionOf(animation))
          byAction.set(action, variants)
        }
        expect(byAction.size).toBeGreaterThan(0)
        for (const [action, variants] of byAction) {
          // All directions must be present — a missing one would make the
          // equality checks below pass trivially. Only the right side of
          // somebody who carries is left out: it is the left one in a mirror.
          const drawn = DIRECTIONS.filter((d) => !(action.startsWith('carry') && d === 'right'))
          expect([...variants.keys()].sort()).toStrictEqual(drawn.map((d) => `${action}-${d}`).sort())
          const [first, ...rest] = [...variants.values()]
          for (const variant of rest) {
            expect(variant.frames).toBe(first.frames)
            expect(variant.duration).toBe(first.duration)
          }
        }
      })
    }
  })
}
