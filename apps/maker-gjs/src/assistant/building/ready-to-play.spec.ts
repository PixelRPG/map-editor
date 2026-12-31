import type { ComponentData, EntityDefinition } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { newFigure } from '../../services/new-figure.ts'
import { readyToPlay } from './ready-to-play.ts'

const figure = (...components: ComponentData[]): EntityDefinition => ({ id: 'one', name: 'One', components })
const speed = (tilesPerSec: number) => ({ type: 'movement', tilesPerSec })
const hearts = (maxHp: number) => ({ type: 'stats', maxHp, hp: maxHp })
const weapon = { type: 'weapon', damage: 1, needsHeldItem: true }

export default async () => {
  await describe('build: somebody who is played from now on', async () => {
    const hero = figure({ type: 'visual', spriteSetId: 'child' }, speed(6), hearts(3), weapon)

    await it('walks and fights as the hero before, and looks as they did', async () => {
      const anna = newFigure('person', 'anna', 'Anna', { spriteSetId: 'granny', ids: [0] })
      const { components } = readyToPlay(anna, hero)
      const others = (list: readonly ComponentData[]) => list.filter(({ type }) => type !== 'movement')
      expect(components.find(({ type }) => type === 'movement')).toStrictEqual(speed(6))
      expect(others(components)).toStrictEqual([...others(anna.components), hearts(3), weapon])
    })

    await it('keeps a speed and hearts that somebody gave them', async () => {
      const own = figure(speed(2), hearts(9))
      expect(readyToPlay(own, hero).components).toStrictEqual([speed(2), hearts(9), weapon])
      expect(readyToPlay(own, undefined)).toStrictEqual(own)
      expect(readyToPlay(hero, hero)).toStrictEqual(hero)
    })
  })
}
