/** Where HUD slots go, without a scene: the game and the editor's preview both ask here. */

import { describe, expect, it } from '@gjsify/unit'

import type { HudAnchor, HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import { hudSlotRoom, placeHudSlots } from './hud-layout.ts'
import { overlaps } from './ui-anchor.ts'

const safe = { x: 0, y: 0, width: 320, height: 180 }
const slot = (id: string, anchor: HudAnchor): HudSlotSpec => ({ id, anchor, order: 0, kind: 'counter', icon: 'coin' })
const SIZE = { width: 60, height: 24 }

export default async () => {
  await describe('placeHudSlots', async () => {
    await it('stacks slots at one place away from the edge, in their order', async () => {
      for (const [anchor, x, ys] of [
        ['top-left', 8, [8, 34]],
        ['top', 130, [8, 34]],
        ['bottom-right', 252, [148, 122]],
      ] as const) {
        const { places, blocks } = placeHudSlots([slot('a', anchor), slot('b', anchor)], () => SIZE, { safe })
        expect([...places.values()].map((at) => [at.x, at.y])).toStrictEqual(ys.map((y) => [x, y]))
        expect(blocks).toStrictEqual([{ x, y: Math.min(...ys), width: 60, height: 50 }])
      }
    })

    await it('gives a slot that is not drawn no place', async () => {
      const sizes: Record<string, typeof SIZE> = { b: SIZE }
      const { places } = placeHudSlots([slot('a', 'top-left'), slot('b', 'top-left')], (id) => sizes[id], { safe })
      expect([...places]).toStrictEqual([['b', { x: 8, y: 8, ...SIZE }]])
    })

    await it('goes along the stack past what is fixed, and lets pips wrap beside it', async () => {
      const fixed = [{ x: 200, y: 0, width: 120, height: 40 }]
      const { places } = placeHudSlots([slot('a', 'top-right')], () => SIZE, { safe, fixed })
      expect(places.get('a')).toStrictEqual({ x: 252, y: 40, ...SIZE })
      const pips = { id: 'p', anchor: 'top-left', order: 0, kind: 'pips', icon: 'heart' } as const
      expect(hudSlotRoom(pips, { safe })).toBe(152)
      expect(hudSlotRoom(pips, { safe, fixed: [{ x: 120, y: 0, width: 40, height: 40 }] })).toBe(112)
    })

    const news: HudSlotSpec = { id: 'news', anchor: 'top', order: 0, kind: 'line', news: true }
    const above = { x: 150, y: 0, width: 16, height: 30 }

    await it('puts a line of news at the lower edge where the hero stands at the upper one', async () => {
      const at = (hero: (typeof above)[], fixed: (typeof above)[] = [], slot = news) =>
        placeHudSlots([slot], () => SIZE, { safe, hero, fixed }).places.get('news') as typeof above
      expect(at([]).y).toBe(8)
      expect(at([{ ...above, y: 80 }]).y).toBe(8)
      expect(at([above]).y).toBe(148)
      expect(at([above], [], { ...news, news: undefined }).y).toBe(8)
      const box = { x: 60, y: 120, width: 200, height: 60 }
      const second = { ...above, y: 150 }
      // Neither onto the text box nor from one hero onto the other.
      for (const place of [at([above], [box]), at([above, second])]) expect(overlaps(above, place)).toBe(false)
      expect(overlaps(at([above], [box]), box)).toBe(false)
      expect(overlaps(at([above, second]), second)).toBe(false)
    })

    await it('leaves a line that is being read where it is, and puts the next beside it', async () => {
      const kept = new Map([['news', { x: 130, y: 148, ...SIZE }]])
      const second = { ...news, id: 'second', order: 1 }
      const { places } = placeHudSlots([news, second], () => SIZE, { safe, hero: [], kept })
      expect(places.get('news')?.y).toBe(148)
      expect(places.get('second')?.y).toBe(8)
      const both = placeHudSlots([news, second], () => SIZE, { safe, hero: [above], kept }).places
      expect(both.get('second')?.y).toBe(122)
    })
  })
}
