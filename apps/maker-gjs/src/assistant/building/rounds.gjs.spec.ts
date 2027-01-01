/** Rounds people and enemies walk, on a copy of the smallest game. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import { BUG, build, built, mapIn, ownParts, partOf, played, projectIn } from './small-fights.fixture.ts'

const PATIENT = { timeout: 60_000 }
const MAP = 'blank-scene'
const GUARD = { person: 'Guard', looks: 'people-merchant', at: [MAP, 3, 3], talk: 'Who goes there?' }
const WAY = [
  { tileX: 3, tileY: 3 },
  { tileX: 6, tileY: 3 },
]
const { moves: _still, ...WILD } = BUG

export default async () => {
  await on('Gjs', async () => {
    await describe('build: a round', async () => {
      await it(
        'is walked by a person and by an enemy, and is one thing to take back',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = [mapIn(folder), projectIn(folder)]
          const beetle = {
            ...WILD,
            at: [MAP, 14, 9],
            round: [
              [14, 9],
              [17, 9],
            ],
          }
          await built(
            bench,
            {
              ...GUARD,
              round: [
                [3, 3],
                [6, 3],
              ],
            },
            beetle,
          )
          expect(partOf(folder, 'guard', 'npc-route')?.waypoints).toBeUndefined()
          expect(ownParts(folder, 'guard', 'npc-route')[0]?.waypoints).toStrictEqual(WAY)
          expect(partOf(folder, 'bug', 'hostile')?.behaviour).toBe('patrol')

          const place = (await callTool(bench, 'look_at_place', {})).text
          expect(place).toContain('Guard [p-guard] walks a round 3,3 > 6,3.')
          expect(place).toContain('Bug [p-bug] walks a round 14,9 > 17,9.')
          expect((await callTool(bench, 'look_at_game', { part: 'things' })).text).toContain('walks a round 3,3 > 6,3')
          const went = await played(bench, ...Array.from({ length: 6 }, () => ['wait 1', 'look']).flat())
          expect(went).toMatch(/Guard [456],3/)
          expect(went).toMatch(/Bug 1[567],9/)

          await callTool(bench, 'build', { undo: 'b1' })
          expect([mapIn(folder), projectIn(folder)]).toStrictEqual(before)
        },
        PATIENT,
      )

      await it(
        'stays with who becomes an enemy and back, and ends with "moves" and on another map',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const round = WAY.map(({ tileX, tileY }) => [tileX, tileY])
          await built(bench, { ...GUARD, round })
          await built(bench, { change: 'Guard', enemy: 'easy' })
          expect(partOf(folder, 'guard', 'hostile')?.behaviour).toBe('patrol')
          expect(ownParts(folder, 'guard', 'npc-route')[0]?.waypoints).toStrictEqual(WAY)
          await built(bench, { change: 'Guard', enemy: false })
          expect(partOf(folder, 'guard', 'npc-route')?.behavior).toBe('route')

          await built(bench, { change: 'Guard', moves: 'still' })
          expect(ownParts(folder, 'guard', 'npc-route')).toStrictEqual([undefined])
          await built(bench, { change: 'Guard', round })
          const text = await built(
            bench,
            { map: 'Yard', size: '20x14', ground: 'Grass' },
            { move: 'Guard', to: ['Yard', 3, 3] },
          )
          expect(text).toContain('The round of Guard was on blank-scene.')
        },
        PATIENT,
      )

      await it(
        'is for one of several, and a change for all of them reaches that one too',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const two = {
            ...WILD,
            at: [
              [MAP, 3, 9],
              [MAP, 14, 9],
            ],
          }
          const round = [
            [3, 9],
            [6, 9],
          ]
          expect((await build(bench, { ...two, round })).text).toContain(
            'Bug stands at blank-scene 3,9 · blank-scene 14,9',
          )
          await built(bench, two, { change: 'Bug', at: [MAP, 3, 9], round })
          expect(partOf(folder, 'bug', 'hostile')?.behaviour).toBe('chase')
          expect(ownParts(folder, 'bug', 'hostile').map((one) => one?.behaviour)).toStrictEqual(['patrol', undefined])
          await built(bench, { change: 'Bug', comes_back: true })
          expect(ownParts(folder, 'bug', 'hostile')[0]).toMatchObject({ behaviour: 'patrol', respawn: true })
          await built(bench, { change: 'Bug', moves: 'follow' })
          expect(ownParts(folder, 'bug', 'hostile')).toStrictEqual([undefined, undefined])
        },
        PATIENT,
      )

      await it(
        'refuses tiles nobody gets to, also for what the same call puts there, and changes nothing',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = [mapIn(folder), projectIn(folder)]
          const why = async (change: object, ...more: object[]) =>
            (await build(bench, { ...GUARD, ...change }, ...more)).text
          expect(await why({ round: [[3, 3]] })).toContain('takes two tiles or more')
          expect(await why({ round: [[3, 3], 6] })).toContain('round[1]: expected [column, row], not 6')
          expect(
            await why({
              round: [
                [3, 3],
                [60, 3],
              ],
            }),
          ).toContain('60,3 on blank-scene is not on the map')
          expect(
            await why({
              round: [
                [3, 3],
                [6, 3],
              ],
              moves: 'wander',
            }),
          ).toContain('say two things')
          const rock = { thing: 'Rock', looks: 'roguelike#55', at: [MAP, 5, 3], talk: 'A rock.' }
          expect(
            await why(
              {
                round: [
                  [3, 3],
                  [7, 3],
                ],
              },
              rock,
            ),
          ).toContain('Guard does not get to 7,3')
          expect(
            await why(
              {
                round: [
                  [3, 3],
                  [5, 3],
                ],
              },
              rock,
            ),
          ).toContain('5,3 on blank-scene is where "Rock" is')
          const nowhere = {
            person: 'Ghost',
            looks: 'people-merchant',
            round: [
              [3, 3],
              [6, 3],
            ],
          }
          expect((await build(bench, nowhere)).text).toContain('Ghost is on none')
          expect([mapIn(folder), projectIn(folder)]).toStrictEqual(before)
        },
        PATIENT,
      )
    })
  })
}
