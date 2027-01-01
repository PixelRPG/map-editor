/** What a picture shows and the words have to say as well: who comes along, and what one can lift. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, templateCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'
import type { Workbench } from './workbench.ts'

const PATIENT = { timeout: 60_000 }

async function built(bench: Workbench, ...changes: object[]): Promise<void> {
  const { text, isRefused } = await callTool(bench, 'build', { why: 'a walk', changes })
  expect(isRefused ? text : '').toBe('')
}
const played = async (bench: Workbench, ...deeds: string[]) => (await callTool(bench, 'play', { do: deeds })).text

/** A passage one tile wide, with a well at its end. `stones` lie in it, from column 5 on. */
const passage = (...stones: number[]) => [
  { map: 'Cave', size: '12x5', ground: 'roguelike:Grass' },
  { begin: ['Cave', 2, 2] },
  ...[1, 3].map((y) => ({
    thing: `Hedge ${y}`,
    looks: 'roguelike:Sign',
    at: Array.from({ length: 12 }, (_, x) => ['Cave', x, y]),
    blocks: true,
  })),
  { thing: 'Well', looks: 'roguelike:Sign', at: ['Cave', 10, 2], talk: 'It is deep.' },
  { thing: 'Rock', looks: 'roguelike:Sign', at: stones.map((x) => ['Cave', x, 2]), carried: true },
]

export default async () => {
  await on('Gjs', async () => {
    await describe('what the picture shows, in words', async () => {
      await it(
        'marks what one can lift, and knows two of a name by their places',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          await built(bench, ...passage(5, 7))
          const place = (await callTool(bench, 'look_at_place', { map: 'Cave' })).text
          expect(place).toContain('\n2| ..@'.replaceAll('.', 'g'))
          expect(place).toContain('R Rock, can be lifted: 5,2 [p-rock], 7,2 [p-rock-2]')
          expect(/Scenery put there: .*/.exec(place)?.[0]).not.toContain('Rock')

          const went = await played(bench, 'look', 'take Rock at 6,2')
          expect(went).toContain('R Rock 5,2 can be lifted')
          expect(went).toContain('STUCK: "Rock" is not at 6,2. On cave it is at 5,2 7,2.')
          expect(await played(bench, 'talk Nobody')).toMatch(/There are: [^.]*Rock/)
        },
        PATIENT,
      )

      await it(
        'lifts nothing on the way to something else, and says what is in the way',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          // Right before the well, where the hero would stand to use it.
          await built(bench, ...passage(9))
          const went = await played(bench, 'use Well')
          expect(went).not.toContain('carries Rock')
          expect(went).toContain('Rock at 9,2 is in the way and can be lifted: "take Rock at 9,2".')
          const lifted = await played(bench, 'take Rock at 9,2', 'use Well')
          expect(lifted).toContain('carries Rock')
          expect(lifted).toContain('"It is deep."')

          await built(
            bench,
            { move: 'Rock', to: ['Cave', 5, 2] },
            { thing: 'Crate', looks: 'roguelike:Sign', at: ['Cave', 7, 2], carried: true },
          )
          const both = await played(bench, 'take Rock', 'use Well')
          expect(both).toContain(
            'Crate at 7,2 is in the way and can be lifted: put Rock down, then "take Crate at 7,2".',
          )
        },
        PATIENT,
      )

      await it(
        'names who comes along, also on another map',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          await built(
            bench,
            { map: 'Cave', size: '12x8', ground: 'roguelike:Grass' },
            { door: ['blank-scene', 10, 3], to: ['Cave', 5, 5] },
            {
              person: 'Ben',
              looks: 'people-merchant',
              at: ['blank-scene', 7, 7],
              talk: { say: 'Wait!', comes_along: true },
            },
          )
          const met = await played(bench, 'talk Ben')
          expect(met).toContain('comes along: Ben')
          expect(met).toContain('\nComes along: Ben.')
          const went = await played(bench, 'talk Ben', 'go Cave', 'look', 'talk Ben')
          expect(went).toMatch(/\| B Ben \d+,\d+ comes along/)
          expect(went).not.toContain('STUCK')
          expect(went.split('\nNow: ')[1]).toContain('Comes along: Ben.')
        },
        PATIENT,
      )
    })
  })
}
