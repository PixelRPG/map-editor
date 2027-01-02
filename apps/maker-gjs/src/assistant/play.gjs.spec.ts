/** Playing a real game in words, as an assistant does. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { FolderDigest } from '../services/folder-digest.ts'
import { benchAt, harvestCopy, templateCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'

const PATIENT = { timeout: 30_000 }
/** The last line names the moment, and each play makes one more. */
const story = (text: string) => text.split('\n').slice(0, -1)
const momentOf = (text: string) => /Kept as "(m\d+)"/.exec(text)?.[1]
const AT_THE_GATE = { map: 'village', at: [29, 14], flags: { 'feast-cake-done': true, 'hide-and-seek-begun': true } }

export default async () => {
  await on('Gjs', async () => {
    await describe('play', async () => {
      const folder = harvestCopy()
      const bench = await benchAt(folder)
      const play = async (input: unknown) => (await callTool(bench, 'play', input)).text

      await it(
        'tells what was said, what is asked and what is different after each deed',
        async () => {
          const text = await play({ do: ['talk Granny', 'choose Yes', 'take lost spoon'] })
          expect(text).toContain(
            '\n  Granny: "A feast needs a cake. Will you help me bake it?"\n  ASKS: 1 Yes! | 2 Not yet | or leave\n2 choose Yes\n',
          )
          expect(text).toContain('\n  "Granny waits for the cake things" is true\n  new task: The feast cake\n')
          expect(text).toContain('\n3 take lost spoon\n  + Big spoon\n')
          expect(text).toContain('\nNow: garden 22,17, looks ')
          expect(text).toContain('; has Big spoon; gold 0; hearts 3 of 3.\nOpen tasks: The feast cake, Get the sugar, ')
        },
        PATIENT,
      )

      await it(
        'takes a thing by what it gives, whatever it is called',
        async () => {
          const small = await benchAt(templateCopy('blank-starter'))
          const changes = [
            { item: 'Oil', looks: 'roguelike:Chest' },
            { thing: 'Left by the sea', gives: 'Oil', at: ['blank-scene', 14, 9] },
          ]
          await callTool(small, 'build', { why: 'oil', changes })
          const { text } = await callTool(small, 'play', { do: ['take oil'] })
          expect(text).toContain('1 take oil\n  + Oil\n')
        },
        PATIENT,
      )

      await it(
        'goes on from where a play ended, and looks at that place',
        async () => {
          const from = momentOf(await play({ do: ['talk Granny', 'choose 1', 'take lost spoon', 'talk plum'] }))
          const text = await play({ from, do: ['talk Plum', 'choose potato', 'choose the carrot'] })
          expect(text).toContain('\n2 choose potato\n  ASKS: 1 The pumpkin | 2 The carrot')
          expect(text).toContain('  STUCK: There is no "potato" to choose.\nNot done any more: choose the carrot.\n')
          expect(await play({ from, do: ['talk Plum', 'choose carrot'] })).toContain('\n  + Sugar\n')
          const place = (await callTool(bench, 'look_at_place', { from })).text
          expect(place).toContain('Garden (garden), ')
          expect(place).toContain('Not there at this moment: ')
          expect(place).toContain('Lost spoon 22,17')
          // The same moment, seen elsewhere.
          const elsewhere = (await callTool(bench, 'look_at_place', { from, map: 'village', at: [12, 16] })).text
          expect(elsewhere).toContain('Village square (village), ')
          expect(elsewhere).toContain('12,16')
          const both = await callTool(bench, 'look_at_place', { from, map: 'village', gold: 3 })
          expect(both.text).toContain('from says all of a moment: leave out gold.')
          // Asked in the middle of a talk: the moment is from before it, with the hero where they were.
          const asked = momentOf(await play({ do: ['talk Granny'] }))
          expect(await play({ from: asked, do: ['look'] })).toContain('\nNow: garden 11,11, ')
          expect(await play({ from, map: 'village', do: ['look'] })).toContain(
            'from says all of a moment: leave out map.',
          )
          expect(await play({ from: 'm99', do: ['look'] })).toContain('There is no moment "m99". There are: m1, ')
        },
        PATIENT,
      )

      await it(
        'says why something cannot be done, and what one could do instead',
        async () => {
          const last = async (input: unknown) => /STUCK: (.*)/.exec(await play(input))?.[1]
          expect(await last({ ...AT_THE_GATE, do: ['go forest'] })).toBe(
            'There is no way from 29,14 to 29,13. One gets as near as 29,14; at 29,13 is Forest gate and Way into the forest and Gate.',
          )
          expect(await last({ do: ['go forest'] })).toBe(
            'No door of garden leads to forest now. The way there: village, then forest.',
          )
          expect(await last({ do: ['talk Baker'] })).toContain(
            'Nobody and nothing on garden is called "Baker". There are: ',
          )
          expect(await last({ do: ['talk Granny', 'go kitchen'] })).toBe(
            'Something waits for "choose" or "leave" first.',
          )
          expect(await last({ map: 'village', do: ['talk Mayor at the feast'] })).toBe(
            '"Mayor at the feast" is not on village at this moment.',
          )
        },
        PATIENT,
      )

      await it(
        'plays through a shop, and to the last page',
        async () => {
          const shop = await play({ ...AT_THE_GATE, gold: 10, do: ['talk Merchant at the stall', 'choose Candle'] })
          expect(shop).toContain('\n  + Candle\n  gold 10 -> 5\n')
          const end = await play({
            map: 'village',
            flags: { 'feast-on': true },
            do: ['talk p-feast-granny', 'choose 1'],
          })
          expect(end).toContain('\n  PAGE ending "The End ')
          expect(end).toContain('secrets found. The feast goes on!": 1 New game | 2 Credits | or leave\n')
          expect(end).toContain('", from before what waits to be chosen: do that deed again.')
        },
        PATIENT,
      )

      await it(
        'lifts a pot, throws it, and takes what was in it',
        async () => {
          const pot = {
            map: 'village',
            at: [19, 12],
            do: ['take Old pot with a cookie', 'look', 'press use', 'wait 1'],
          }
          const text = await play({ ...pot, do: [...pot.do, 'take Cookie'] })
          expect(text).toContain('\n1 take Old pot with a cookie\n  carries Old pot with a cookie\n2 look\n')
          expect(text).toContain(' | "Space: Throw"\n')
          expect(text).toContain('\n  Old pot with a cookie breaks\n  there now: Cookie\n')
          expect(text).toContain('\n  + Cookie\n')
        },
        PATIENT,
      )

      await it(
        'says that a thing sinks when it is thrown into the pond',
        async () => {
          const pumpkin = { map: 'garden', at: [21, 9], do: ['take Ripe pumpkin'] }
          const text = await play({
            ...pumpkin,
            do: [...pumpkin.do, 'walk 25,13', 'walk 25,14', 'press use', 'wait 1'],
          })
          expect(text).toContain('\n  Ripe pumpkin sinks\n')
        },
        PATIENT,
      )

      await it(
        'takes an answer by its name before its place in the list',
        async () => {
          const numbers = harvestCopy()
          const path = `${numbers}/game-project.json`
          const text = new TextDecoder().decode(GLib.file_get_contents(path)[1])
          // Granny asks for a number now: her "Yes!" is called 2, and "Not yet" is called 1.
          const called = text.replace(/"en": *"Yes!"/, '"en": "2"').replace(/"en": *"Not yet"/, '"en": "1"')
          GLib.file_set_contents(path, called)
          const numbered = await benchAt(numbers)
          const answer = async (word: string) =>
            (await callTool(numbered, 'play', { do: ['talk Granny', `choose ${word}`] })).text
          const two = await answer('2')
          expect(two).toContain('\n  ASKS: 1 2 | 2 1 | or leave\n')
          expect(two).toContain('\n  "Granny waits for the cake things" is true\n')
          expect(await answer('1')).not.toContain('"Granny waits for the cake things" is true')
          expect(await answer('yes')).toContain('\n  "Granny waits for the cake things" is true\n')
        },
        PATIENT,
      )

      await it(
        'tells of footprints on the floor when one looks',
        async () => {
          const text = await play({ map: 'bakery', at: [6, 5], do: ['look', 'walk 4,5', 'look'] })
          expect(text.match(/Left on the floor by who walked there: .*/g)).toStrictEqual([
            'Left on the floor by who walked there: White footprints 5,5.',
          ])
        },
        PATIENT,
      )

      await it(
        'takes a map by its name in any language, and of two things with one name the one that does something',
        async () => {
          const text = await play({ do: ["go granny's kitchen", 'go to Garten', 'go village square'] })
          expect(text.match(/now on .*/g)?.map((line) => line.split(' ')[2])).toStrictEqual([
            'kitchen',
            'garden',
            'village',
          ])
          const lamp = { map: 'glasshouse', at: [25, 15], flags: { 'chilli-2-awake': true }, do: ['use Flower lamp'] }
          expect(await play(lamp)).toContain('\n  "The right lamp shines" is true\n')
        },
        PATIENT,
      )

      await it(
        'says of several who did it, whose it is now and where each of them is',
        async () => {
          const text = await play({ players: 2, do: [{ who: 2, talk: 'Granny' }, 'choose 1', 'take Lost spoon'] })
          expect(text.startsWith('1 hero 2: talk Granny\n')).toBe(true)
          expect(text).toContain('\n  ASKS hero 2: 1 Yes! | 2 Not yet | or leave\n2 hero 2: choose 1\n')
          expect(text).toContain('\n3 hero 1: take Lost spoon\n  hero 1: + Big spoon; wears Big spoon (hand)\n')
          expect(text).toContain(
            '\nNow: garden.\nHero 1 (Child) 22,17, looks right; has Big spoon; gold 0; hearts 3 of 3.\n' +
              'Hero 2 (Child with curls) 9,10, looks left; has nothing; gold 0; hearts 3 of 3.\nOpen tasks: ',
          )
          const wrong = await play({
            players: 2,
            do: [{ who: 2, talk: 'Granny' }, { who: 1, look: true }, { who: 1, choose: 1 }, 'look'],
          })
          expect(wrong).toContain('\n2 hero 1: look\n  ASKS hero 2: ')
          expect(wrong).toContain('  STUCK: Hero 2 is asked, and nobody else can answer.\nNot done any more: look.\n')
        },
        PATIENT,
      )

      await it(
        'goes on with all of them, and a door takes all along',
        async () => {
          const from = momentOf(await play({ players: 2, do: [{ who: 2, take: 'Lost spoon' }] }))
          const text = await play({
            from,
            do: [
              { who: 2, look: true },
              { who: 2, go: 'kitchen' },
            ],
          })
          expect(text).toContain('\n@ hero 1 ')
          expect(text).toContain(' | 2 hero 2 22,17 | ')
          expect(text).toContain('\n  now on kitchen: hero 1 5,7, hero 2 ')
          expect(text).toContain('\nHero 2 (Child with curls) ')
          expect((await callTool(bench, 'look_at_place', { from })).text).toContain('\n2 a hero at 22,17, ')
          const stops = ['choose Who plays', 'choose Player 2', 'choose Stop for now']
          const alone = await play({ from, do: [{ who: 2, press: 'menu' }, ...stops, { who: 2, look: true }] })
          expect(alone).toContain('\n5 hero 2: look\n  STUCK: Hero 2 does not play any more.\nNow: garden 11,11, ')
          // The things of whoever stopped playing go to the first one.
          expect(await play({ from, players: 1, do: ['look'] })).toContain(
            '\nNow: garden 11,11, looks up; has Big spoon; ',
          )
        },
        PATIENT,
      )

      await it(
        'shows what is there for two only, and that each has what they took',
        async () => {
          const text = await play({
            ...{ players: 2, map: 'glasshouse', at: [13, 13], has: { 'watering-can': 1 } },
            flags: { 'can-found': true, 'chilli-awake': true },
            do: ['use Water wheel', { who: 2, take: 'Second watering can' }, { who: 2, hit: 'Hot chilli' }],
          })
          expect(text).toContain('With so many hands the water runs to both sides.')
          expect(text).toContain('\n  hero 2: + Watering can; wears Watering can (hand)\n')
          expect(text).toContain('\n  "The hot chilli is awake" is true\n')
          expect(text.match(/^Hero .* has Watering can; /gm)?.length).toBe(2)
        },
        PATIENT,
      )

      await it(
        'says where the hero is when a door led beyond the edge of a map',
        async () => {
          const broken = harvestCopy()
          const file = `${broken}/maps/garden.json`
          const garden = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(file)[1]))
          const door = garden.objectPlacements.find(({ id }: { id: string }) => id === 'p-house-door')
          const leads = door.inline.components.find(({ type }: { type: string }) => type === 'teleport')
          Object.assign(leads, { targetTileX: 99, targetTileY: 99 })
          GLib.file_set_contents(file, JSON.stringify(garden))
          const there = await benchAt(broken)
          for (const deed of ['look', 'walk 3,3', 'go garden']) {
            const { text } = await callTool(there, 'play', { do: ['go kitchen', deed] })
            expect(text).toContain(
              `\n2 ${deed}\n  STUCK: The hero is beyond the edge of the map, and nothing leads back.\nNow: kitchen nowhere, `,
            )
          }
        },
        PATIENT,
      )

      await it(
        'refuses more than the game is for, and says what changes that',
        async () => {
          const refused = async (input: unknown, at = bench) => {
            const { isRefused, text } = await callTool(at, 'play', input)
            return isRefused ? text.split('\n')[0] : 'was played'
          }
          expect(await refused({ players: 3, do: ['look'] })).toBe(
            'players cannot be 3: this game is for 1 to 2. In build {"change":"game","players":3} changes that.',
          )
          const blank = await benchAt(templateCopy('blank-starter'))
          expect(await refused({ players: 2, do: ['look'] }, blank)).toContain(
            'players cannot be 2: this game is for one. In build {"change":"game","players":2} changes that.',
          )
          expect(await refused({ players: 5, do: ['look'] })).toBe(
            'players cannot be 5: this game is for 1 to 2. No game is for more than 4.',
          )
          expect(await refused({ do: [{ who: 2, look: true }] })).toBe(
            'do 1.who names one of several, and one plays: say "players": 2.',
          )
          expect(await refused({ players: 2, do: [{ who: 3, look: true }] })).toBe(
            'do 1.who has to be from 1 to 2, not 3.',
          )
          expect(await refused({ players: 2, do: [{ who: 2, go: 'moon' }] })).toContain('The game has no map "moon".')
          expect(await refused({ players: 2, do: [{ who: 2, go: 'inn', look: true }] })).toContain(
            'do 1.look comes after "go": one deed each',
          )
          expect(await refused({ players: 2, do: [{ who: 2 }] })).toContain('do 1.go or another deed is missing')
          expect(await refused({ players: 2, do: [{ who: 2, sing: 'la' }] })).toContain('There is no "do 1.sing".')
        },
        PATIENT,
      )

      await it(
        'refuses before anything is played what nobody can do',
        async () => {
          const refused = async (...deeds: unknown[]) => {
            const { isRefused, text } = await callTool(bench, 'play', { do: deeds })
            return isRefused ? text.split('\n')[0] : 'was played'
          }
          expect(await refused('look', 'sing')).toContain(
            'do 2 ("sing") begins with no word I know. There are: go, talk, ',
          )
          expect(await refused('go moon')).toContain('The game has no map "moon". It has: garden')
          expect(await refused('walk home')).toContain('has to be a tile, as "walk 12,7".')
          expect(await refused('wait 900')).toContain('has to be seconds, up to 60.')
          expect(await refused(7)).toContain('do 1 (7) has to be a text')
          expect(await refused(...new Array(7).fill('look'))).toContain('do has to have at most 6 "look".')
          expect(await refused()).toContain('do has to be 1 to 40 deeds, not 0.')
        },
        PATIENT,
      )

      await it(
        'tells the same with a picture and without, and leaves the game as it is',
        async () => {
          const before = new FolderDigest().of(`${folder}/maps`)
          const input = { map: 'kitchen', do: ['look', 'use Chest', 'look'] }
          const [words, both] = [
            await callTool(bench, 'play', input),
            await callTool(await benchAt(folder, 'full'), 'play', input),
          ]
          expect(story(words.text)).toStrictEqual(story(both.text))
          expect(words.text.startsWith('1 look\n')).toBe(true)
          expect(words.text).toContain('\nIn words on the screen: "')
          expect(words.pictures).toBe(undefined)
          expect(both.pictures?.map(({ width, height }) => [width, height])).toStrictEqual([[972, 368]])
          expect(new FolderDigest().of(`${folder}/maps`)).toBe(before)
        },
        PATIENT,
      )
    })
  })
}
