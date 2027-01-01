/** What an assistant hears that wrote a name as the answers tell it, and of colours it cannot see. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'

const PATIENT = { timeout: 60_000 }

export default async () => {
  await on('Gjs', async () => {
    await describe('build: a refusal shows the call', async () => {
      await it(
        'where name and place were written as one',
        async () => {
          const bench = await benchAt(harvestCopy())
          const why = (change: object) =>
            callTool(bench, 'build', { why: 'x', changes: [change] }).then(({ text }) => text, String)
          const right = (key: string) =>
            `changes[0].${key}: the place goes into a field of its own: "${key}": "Bakery door", "at": ["village", 23, 9]`
          expect(await why({ change: 'Bakery door at village 23,9', talk: 'Closed' })).toContain(right('change'))
          expect(await why({ remove: 'bakery door (door) at Village square 23,9' })).toContain(
            '"remove": "bakery door", "at": ["village", 23, 9]',
          )
          expect(await why({ move: 'Bakery door at 23,9', to: ['village', 24, 9] })).toContain(right('move'))
          // That call is one that is taken.
          const told = await why({ change: 'Bakery door', at: ['village', 23, 9], name: 'Front door' })
          expect(told).toContain('Done as b1')
          // Nothing of that name is there, so there is no such call to show.
          expect(await why({ change: 'Bakery door at village 1,1', talk: 'Closed' })).toContain(
            'there is nobody and nothing called "Bakery door at village 1,1"',
          )
        },
        PATIENT,
      )

      await it(
        'where several have the name, with each place as it is sent',
        async () => {
          const bench = await benchAt(harvestCopy())
          const changes = [{ change: 'Bakery door', at: ['village', 24, 9], talk: 'Closed' }]
          const refused = await callTool(bench, 'build', { why: 'x', changes }).then(({ text }) => text, String)
          expect(refused).toContain('"Bakery door" is not at village 24,9. It is at: ["village", 23, 9]')
        },
        PATIENT,
      )
    })

    await describe('look_at_pictures: how colours look', async () => {
      await it(
        'is said of those of a building whose name does not say it',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          const { text } = await callTool(bench, 'look_at_pictures', { sheet: 'roguelike' })
          const line = text.split('\n').find((one) => one.startsWith('How their colours look')) ?? ''
          const groups =
            line
              .split(/: (.*)/s)[1]
              ?.slice(0, -1)
              .split('; ') ?? []
          const of = (looks: string) => groups.find((one) => one.startsWith(`${looks}: `))
          expect(of('nearly white, a little blue')).toContain('light blue roof')
          expect(of('light brown')).toContain('orange roof')
          expect(line.includes('grey wall')).toBe(false)
        },
        PATIENT,
      )
    })
  })
}
