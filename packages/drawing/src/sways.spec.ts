import { describe, expect, it } from '@gjsify/unit'

import type { Drawing } from './drawing.ts'
import { CACTUS, FIR, FLOWER_IN_LEAVES, REEDS, TUFT, WIDE_FLOWER } from './growing.fixture.ts'
import { movedBy } from './moved-by.ts'
import { SUNFLOWER } from './moving.fixture.ts'
import { letterAt } from './pixel-map.ts'
import { tornIn } from './torn.fixture.ts'

/** The pictures in the order they are seen, each step once. */
function stepsOf(drawing: Drawing): Drawing[] {
  const movement = movedBy(drawing, 'sways')
  if (!movement) throw new Error('it stands still')
  return movement.steps.map(({ picture }) => (picture === 0 ? drawing : movement.pictures[picture - 1]))
}

/** The first step in which one of these places looks different. */
const firstChange = (drawing: Drawing, isMeant: (x: number, y: number) => boolean): number =>
  stepsOf(drawing).findIndex((step) =>
    drawing.rows.some((row, y) => [...row].some((letter, x) => isMeant(x, y) && letterAt(step, x, y) !== letter)),
  )

const LAST_OF_HEAD = 15

export default async () => {
  await describe('a plant in the wind', async () => {
    await it('is never torn, and its head goes as one', async () => {
      const plants = { SUNFLOWER, WIDE_FLOWER, REEDS, TUFT, FLOWER_IN_LEAVES }
      const torn = Object.entries(plants).flatMap(([name, drawing]) =>
        stepsOf(drawing).flatMap((step, at) => tornIn(drawing, step).map((what) => `${name}, step ${at}: ${what}`)),
      )
      expect(torn).toStrictEqual([])
    })

    await it('begins below: the leaves, then the head', async () => {
      for (const flower of [SUNFLOWER, WIDE_FLOWER]) {
        const leaves = firstChange(flower, (x, y) => y > LAST_OF_HEAD && (x < 7 || x > 8))
        const head = firstChange(flower, (_, y) => y <= 1)
        expect(leaves > 0 && head > leaves).toBe(true)
      }
    })

    await it('leans to both sides where there is room, and rises before', async () => {
      const topOf = (step: Drawing) => {
        const y = step.rows.findIndex((row) => /[a-z]/.test(row))
        return [step.rows[y].search(/[a-z]/), y]
      }
      const ways = stepsOf(SUNFLOWER).map(topOf)
      const seen = ways.filter((way, at) => at === 0 || way.join() !== ways[at - 1].join())
      expect(seen).toStrictEqual([
        [7, 2],
        [7, 1],
        [8, 2],
        [8, 3],
        [8, 2],
        [7, 2],
        [6, 2],
      ])
    })

    await it('nods where its head is as wide as the picture', async () => {
      const heads = new Set(stepsOf(WIDE_FLOWER).map((step) => step.rows.findIndex((row) => row.includes('a'))))
      expect([...heads]).toStrictEqual([0, 1])
    })

    await it('lets each reed go by itself', async () => {
      // A row through each of the three brown heads, and its columns.
      const heads = [
        { y: 2, from: 0, to: 4 },
        { y: 5, from: 5, to: 8 },
        { y: 4, from: 12, to: 15 },
      ]
      const when = heads.map(({ y, from, to }) =>
        stepsOf(REEDS)
          .map((step) => REEDS.rows[y].slice(from, to) !== step.rows[y].slice(from, to))
          .join(),
      )
      expect(new Set(when).size).toBe(heads.length)
    })

    await it('leaves no gap between a stem and the leaf beside it that stands on the ground', async () => {
      const flower: Drawing = {
        rows: [
          '..yyy...',
          '..yyy...',
          '..yyy...',
          '...g....',
          '...g....',
          '.llg....',
          '.llg....',
          '.llg....',
          '.llg....',
        ],
        colours: { y: '#f6c430', g: '#3f9d3f', l: '#8fd05a' },
      }
      for (const step of stepsOf(flower)) {
        for (const row of step.rows.slice(5)) expect(row).toContain('lg')
      }
    })

    await it('keeps the light edge of a bush', async () => {
      const bush: Drawing = {
        rows: ['..gggg..', '.gggggl.', 'ggggggl.', 'ggggggl.', '.gggggl.', '..gggg..'],
        colours: { g: '#3f9d3f', l: '#8fd05a' },
      }
      expect(movedBy(bush, 'sways')).toBe(null)
    })

    await it('stands on the ground', async () => {
      for (const drawing of [SUNFLOWER, WIDE_FLOWER, REEDS, TUFT, FLOWER_IN_LEAVES]) {
        for (const step of stepsOf(drawing)) expect(step.rows.at(-1)).toBe(drawing.rows.at(-1))
      }
    })

    await it('does not bend what is thick', async () => {
      for (const drawing of [CACTUS, FIR]) expect(movedBy(drawing, 'sways')).toBe(null)
    })
  })
}
