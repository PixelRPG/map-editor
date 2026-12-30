/** Whether everybody can tell the players by their colours, also who sees no red, no green or no blue. */

import { describe, expect, it } from '@gjsify/unit'
import { apart, EYES } from './colour-eyes.fixture.ts'
import { PLAYER_COLOURS, PLAYER_EDGES } from './player-colours.ts'
import { playerPlateRows } from './player-plate.ts'

/** What a mark lies on: the colours pictures of our own game are mostly made of, and white for snow. */
const GROUNDS = {
  snow: '#ffffff',
  grass: '#6fb552',
  path: '#e6c184',
  wood: '#7d5140',
  'light wood': '#e2b47e',
  carpet: '#943e3c',
  'forest at night': '#3c6974',
  'water at night': '#3068d3',
  'a dark room': '#15192b',
} as const

export default async () => {
  await describe('the colours of the players', async () => {
    await it('are far apart for every eye', async () => {
      const near = Object.entries(EYES).flatMap(([name, eye]) =>
        PLAYER_COLOURS.flatMap((colour, i) =>
          PLAYER_COLOURS.slice(i + 1)
            .filter((other) => apart(colour, other, eye) < 20)
            .map((other) => `${name}: ${colour} and ${other}`),
        ),
      )
      expect(near).toStrictEqual([])
    })

    await it('are read on their edge by every eye, and one of the two is seen on any ground', async () => {
      const lost = Object.entries(EYES).flatMap(([name, eye]) =>
        PLAYER_COLOURS.flatMap((colour, i) => [
          ...(apart(colour, PLAYER_EDGES[i], eye) < 20 ? [`${name}: ${colour} on its edge`] : []),
          ...Object.entries(GROUNDS)
            .filter(([, ground]) => Math.max(apart(colour, ground, eye), apart(PLAYER_EDGES[i], ground, eye)) < 20)
            .map(([ground]) => `${name}: ${colour} on ${ground}`),
        ]),
      )
      expect(lost).toStrictEqual([])
    })

    await it('have a number each beside them, in a plate of one size', async () => {
      const plates = PLAYER_COLOURS.map((_, i) => playerPlateRows(i + 1).rows)
      expect(new Set(plates.map((rows) => rows.join('\n'))).size).toBe(4)
      expect(new Set(plates.flat().map((row) => row.length)).size).toBe(1)
    })
  })
}
