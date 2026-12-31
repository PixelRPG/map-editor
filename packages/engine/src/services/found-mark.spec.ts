import { describe, expect, it } from '@gjsify/unit'

import { Actor, type Engine as ExcaliburEngine, Scene } from 'excalibur'

import { PlacementIdComponent } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { FOUND_MARK_MS, foundMarkStrength, markFound } from './found-mark.ts'
import { setToolsHere } from './runtime-mode.ts'

export default async () => {
  await describe('the mark on a found thing', async () => {
    const strengths = (isStill: boolean) =>
      Array.from({ length: 28 }, (_none, i) => foundMarkStrength((i * FOUND_MARK_MS) / 28, isStill) ?? 0)

    await it('comes and goes, is never quite gone, and then it is over', async () => {
      expect(Math.max(...strengths(false))).toBe(1)
      expect(Math.min(...strengths(false)) < 0.4).toBe(true)
      expect(Math.min(...strengths(false)) > 0.3).toBe(true)
      expect(foundMarkStrength(FOUND_MARK_MS, false)).toBe(null)
    })

    await it('is still where less motion is wanted, for as long', async () => {
      expect(new Set(strengths(true)).size).toBe(1)
      expect(foundMarkStrength(FOUND_MARK_MS, true)).toBe(null)
    })

    await it('goes in time while the editor rests, where a frame counts for one millisecond', async () => {
      const scene = new Scene()
      setToolsHere(scene, true)
      const thing = new Actor({ width: 16, height: 16 })
      thing.addComponent(new PlacementIdComponent('lost'))
      scene.add(thing)
      const { now } = performance
      let time = 0
      performance.now = () => time
      try {
        expect(markFound(scene as MapScene, 'lost', true)).toBe(true)
        const mark = scene.actors.find(({ name }) => name === 'found-mark')
        const lookAt = (at: number) => {
          time = at
          mark?.onPostUpdate({} as ExcaliburEngine, 1)
          return mark?.isActive
        }
        expect([lookAt(FOUND_MARK_MS - 1), lookAt(FOUND_MARK_MS)]).toStrictEqual([true, false])
      } finally {
        performance.now = now
      }
    })
  })
}
