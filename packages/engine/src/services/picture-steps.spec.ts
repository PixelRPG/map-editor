/** Which step a picture that moves is at, in which cell and when. */

import { describe, expect, it } from '@gjsify/unit'

import type { MovesWithNeighbours } from '../types/data/index.ts'
import { type Cell, pictureStepAt, pictureSteps, untilNextStep } from './picture-steps.ts'

const four = (neighbours?: MovesWithNeighbours, inPiece?: Cell) =>
  pictureSteps(
    [250, 250, 250, 250].map((duration) => ({ duration })),
    neighbours,
    inPiece,
  )
const inARow = Array.from({ length: 8 }, (_, x) => ({ x, y: 0 }))

export default async () => {
  await describe('the steps of a picture', async () => {
    await it('follow one another and begin again', async () => {
      const steps = pictureSteps([{ duration: 100 }, { duration: 300 }, { duration: 50 }], 'together')
      const at = (ms: number) => pictureStepAt(steps, ms, { x: 3, y: 4 })
      expect([0, 99, 100, 399, 400, 449, 450, 1000].map(at)).toStrictEqual([0, 0, 1, 1, 2, 2, 0, 1])
    })

    await it('are the same everywhere for water, and go over a meadow with the wind', async () => {
      const shown = (neighbours: MovesWithNeighbours, ms: number) =>
        inARow.map((cell) => pictureStepAt(four(neighbours), ms, cell)).join('')
      expect(shown('together', 300)).toBe('11111111')
      expect([0, 250, 500].map((ms) => shown('wind', ms))).toStrictEqual(['03210321', '10321032', '21032103'])
    })

    await it('begin with another one beside each other when nobody says anything', async () => {
      const cells = Array.from({ length: 400 }, (_, i) => ({ x: (i % 20) - 10, y: Math.floor(i / 20) - 10 }))
      const counts = [0, 0, 0, 0]
      for (const cell of cells) counts[pictureStepAt(four(), 0, cell)]++
      expect(counts.every((count) => count > 60)).toBe(true)
      const beside = cells.filter(
        ({ x, y }) => pictureStepAt(four(), 0, { x, y }) === pictureStepAt(four(), 0, { x: x + 1, y }),
      )
      expect(beside.length < 160).toBe(true)
    })

    await it('are the same in all tiles of one picture, wherever it stands', async () => {
      for (const neighbours of ['apart', 'wind'] as const) {
        const whole = [0, 1].flatMap((x) => [0, 1, 2].map((y) => ({ x, y })))
        for (const left of [-7, 0, 5, 12]) {
          const shown = whole.map((tile) =>
            pictureStepAt(four(neighbours, tile), 800, { x: left + tile.x, y: 9 + tile.y }),
          )
          expect(new Set(shown).size).toBe(1)
        }
      }
    })

    await it('change in the same moment all over the map, and nothing does in between', async () => {
      const ms = 4321
      const wait = untilNextStep(four('wind'), ms)
      expect(wait).toBe(179)
      const shown = (at: number) => inARow.map((cell) => pictureStepAt(four('wind'), at, cell)).join('')
      expect(shown(ms + wait - 1)).toBe(shown(ms))
      expect(inARow.filter((_, i) => shown(ms + wait)[i] === shown(ms)[i])).toStrictEqual([])
    })

    await it('are never shorter than a frame the editor can rest from', async () => {
      const wild = pictureSteps([{ duration: 0 }, { duration: -5 }], 'together')
      expect([untilNextStep(wild, 0), untilNextStep(pictureSteps([{ duration: 200 }]), 0)]).toStrictEqual([
        50,
        Number.POSITIVE_INFINITY,
      ])
    })

    await it('can be counted however long a file says they are', async () => {
      const endless = pictureSteps([{ duration: 1e308 }, { duration: 1e308 }], 'together')
      expect([pictureStepAt(endless, 1000, { x: 0, y: 0 }), untilNextStep(endless, 1000)]).toStrictEqual([0, 3_599_000])
    })
  })
}
