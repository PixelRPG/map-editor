/** Things, items and tasks a model builds, moves and removes, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData, MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'
import { KINDS } from './changes.ts'

const PATIENT = { timeout: 60_000 }

const readJson = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
const projectIn = (folder: string): GameProjectData => readJson(`${folder}/game-project.json`)
const mapIn = (folder: string, id: string): MapData => readJson(`${folder}/maps/${id}.json`)
const thingIn = (folder: string, name: string) => projectIn(folder).entityLibrary?.find((one) => one.name === name)

const build = (bench: Workbench, ...changes: readonly object[]) =>
  callTool(bench, 'build', { why: 'a thought', changes })
const played = async (bench: Workbench, input: object) => (await callTool(bench, 'play', input)).text
const talkOf = async (bench: Workbench, of: string) =>
  (await callTool(bench, 'look_at_game', { part: 'talks', of })).text

const CHEST = {
  thing: 'Old chest',
  looks: 'garden#189',
  at: [
    ['village', 14, 17],
    ['village', 16, 17],
  ],
  own_memory: 'the old chest is open',
  talk: { say: 'A cake!', give: 'Honey cake', set: 'the old chest is open' },
  while: { when: 'the old chest is open', looks: 'garden#190', talk: 'It is empty.' },
}
const CAKE = { item: 'Honey cake', looks: 'garden#237', price: 5, use: { say: 'How sweet!', heal: 2 } }

export default async () => {
  await on('Gjs', async () => {
    await describe('build: things, items and tasks', async () => {
      await it(
        'does what the example of every kind of change says',
        async () => {
          const bench = await benchAt(harvestCopy())
          for (const { example } of Object.values(KINDS)) {
            const { text, isRefused } = await callTool(bench, 'build', { why: 'x', changes: [example], only_try: true })
            expect(isRefused ? text : '').toBe('')
          }
        },
        PATIENT,
      )

      await it(
        'starts what lies on a painted wall by pressing, as nobody can walk there',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const [wall, meadow] = [
            ['village', 12, 12],
            ['village', 14, 17],
          ]
          const startOf = (name: string) => thingIn(folder, name)?.components.find(({ type }) => type === 'trigger')?.on
          const beam = { thing: 'Old beam', at: wall, talk: 'It is oak.' }
          const refused = await build(bench, { ...beam, starts: 'walk_onto' })
          expect(refused.text).toContain('12,12 on village is a wall')
          expect((await build(bench, { ...beam, at: [wall, meadow] })).text).toContain('12,12 on village is a wall')
          const made = await build(bench, beam, { thing: 'Soft moss', at: meadow, talk: 'It is wet.' })
          expect(made.isRefused ? made.text : '').toBe('')
          expect([startOf('Old beam'), startOf('Soft moss')]).toStrictEqual(['action-button', 'walk-onto'])
        },
        PATIENT,
      )

      await it(
        'makes chests that each remember for themselves that they are open, and takes all of it back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const { text } = await build(bench, CHEST, CAKE)
          expect(text).toContain('item "Honey cake"')
          expect(text).toContain('Old chest (thing) at village 14,17 and village 16,17')

          const next = await benchAt(folder)
          const said = await played(next, {
            map: 'village',
            at: [14, 18],
            do: ['press up', 'press use', 'press use', 'press use', 'press use', 'walk 16,18', 'press up', 'press use'],
          })
          expect(said.match(/"A cake!"/g)?.length).toBe(2)
          expect(said).toContain('"It is empty."')
          expect(said).toContain('+ Honey cake')

          await callTool(next, 'build', { undo: 'b1' })
          const shipped = projectIn('../../games/harvest')
          const now = projectIn(folder)
          expect(now.items).toStrictEqual(shipped.items)
          expect(now.flags).toStrictEqual(shipped.flags)
          expect(now.entityLibrary).toStrictEqual(shipped.entityLibrary)
        },
        PATIENT,
      )

      await it(
        'shows what is another way while something is so, takes it back as it was shown, and keeps its id',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await build(bench, CHEST, CAKE)
          const shown = (await talkOf(bench, 'Old chest')).split('\n').at(-1) as string
          expect(JSON.parse(shown)).toStrictEqual({
            when: 'the old chest is open',
            looks: 'garden#190',
            talk: [{ say: 'It is empty.' }],
          })
          const before = thingIn(folder, 'Old chest')?.states
          expect((await build(bench, { change: 'Old chest', while: [JSON.parse(shown)] })).text).toContain(
            'It is like that already.',
          )
          await build(bench, { change: 'Old chest', while: { ...JSON.parse(shown), blocks: false, talk: 'Nothing.' } })
          const [state] = thingIn(folder, 'Old chest')?.states ?? []
          expect(state.id).toBe(before?.[0].id)
          expect(state.components.find(({ type }) => type === 'collision')).toStrictEqual({
            type: 'collision',
            blocking: false,
          })
          const { text } = await build(bench, { change: 'Old chest', while: [] })
          expect(text).toContain('Changed: Old chest (thing): while.')
          expect(thingIn(folder, 'Old chest')?.states).toBe(undefined)
        },
        PATIENT,
      )

      await it(
        'knows what one expects of a thing: a sign is pressed and solid, what nobody sees is walked onto',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await build(
            bench,
            { thing: 'Statue', looks: 'garden#188', at: ['village', 14, 17] },
            { thing: 'Board', looks: 'garden#188', talk: 'Hello.' },
            { thing: 'Wind', talk: 'Brr!', at: ['village', 14, 18] },
            { thing: 'Cake on the ground', gives: 'Cookie' },
          )
          const partsOf = (name: string) =>
            Object.fromEntries((thingIn(folder, name)?.components ?? []).map(({ type, ...rest }) => [type, rest]))
          expect(Object.keys(partsOf('Statue'))).toStrictEqual(['visual', 'collision'])
          expect(partsOf('Board').trigger).toStrictEqual({ on: 'action-button' })
          expect(partsOf('Board').collision).toStrictEqual({})
          expect(partsOf('Wind').trigger).toStrictEqual({ on: 'walk-onto' })
          expect(partsOf('Wind').collision).toBe(undefined)
          const { visual, trigger, collision } = partsOf('Cake on the ground')
          expect(visual).toStrictEqual({ spriteSetId: 'garden', spriteId: 237 })
          expect(trigger).toStrictEqual({ on: 'walk-onto' })
          expect(collision).toBe(undefined)
          expect(await played(bench, { map: 'village', at: [15, 18], do: ['walk 14,18'] })).toContain('"Brr!"')
        },
        PATIENT,
      )

      await it(
        'makes a task that comes and is done, and an item that is used up',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { text } = await build(
            bench,
            CAKE,
            { task: 'Feed the mayor', from: { has: 'Honey cake' }, done: 'the mayor has eaten' },
            {
              change: 'Mayor',
              talk: { 'before 0': { when: { has: 'Honey cake' }, say: 'Yum!', set: 'the mayor has eaten' } },
            },
          )
          expect(text).toContain('task "Feed the mayor"')
          expect(text).toContain('Next: play {"map":"village","do":["talk Mayor"]}')
          const said = await played(bench, { map: 'village', has: { 'Honey cake': 1 }, do: ['talk Mayor'] })
          expect(said).toContain('"the mayor has eaten" is true')
          expect(said).toContain('task done: Feed the mayor')
          expect(await talkOf(bench, 'Honey cake')).toContain('0 {"say":"How sweet!","heal":2}')
        },
        PATIENT,
      )
    })

    await describe('build: things that are there already', async () => {
      await it(
        'tells by the fields, by "kind" or by a place what a shared name means, and refuses a guess',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await build(bench, CAKE, { thing: 'Honey cake', gives: 'Honey cake', at: ['village', 14, 17] })
          expect((await build(bench, { change: 'Honey cake', price: 9 })).text).toContain(
            'Changed: item "Honey cake": price.',
          )
          expect((await build(bench, { change: 'Honey cake', name: 'Cake' })).text).toContain(
            'changes[0].change: several are called "Honey cake": person or thing, item. Say which with "kind", as "item"',
          )
          await build(bench, { change: 'Honey cake', kind: 'thing', name: 'Cake on a plate' })
          expect(thingIn(folder, 'Cake on a plate')).not.toBe(undefined)
          const { text } = await build(
            bench,
            { change: 'Granny', price: 3 },
            { change: 'Honey cake', strength: 2 },
            { change: 'Honey cake', at: ['village', 1, 1], price: 2 },
            { item: 'honey cake' },
            { task: 'Rest' },
            { thing: 'Rock', looks: 'garden:Rokc' },
            { thing: 'Pond', looks: 'garden' },
          )
          expect(text).toContain(
            'changes[0].price: no person has that. A person takes: name, looks, enemy, moves, round, talk, defeated, ',
          )
          expect(text).toContain('changes[1].strength is for what is worn or held')
          expect(text).toContain('changes[2].at: "Honey cake" is not at village 1,1')
          expect(text).toContain('changes[3].item: there is an item "honey cake" already')
          expect(text).toContain('changes[4].done is missing')
          expect(text).toContain('changes[5].looks: there is no picture "garden:Rokc"')
          expect(text).toContain('changes[6].looks: "garden" is a sheet with many pictures')
        },
        PATIENT,
      )

      await it(
        'moves somebody on a map and to another one, and they stay who they are for a save',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await build(bench, CHEST, CAKE)
          // The second of the two, wherever it is.
          const chestsOn = (map: string) =>
            (mapIn(folder, map).objectPlacements ?? []).filter(({ id }) => id === 'p-old-chest-2')
          const [old] = chestsOn('village')
          expect((await build(bench, { move: 'Old chest', to: ['village', 13, 17] })).text).toContain(
            '"Old chest" is in several places. Say which with "at": ["village", 14, 17] · ["village", 16, 17]',
          )
          const at = ['village', 16, 17]
          expect((await build(bench, { move: 'Old chest', at, to: ['village', 14, 12] })).text).toContain(
            'where "Boy with a flute" is. Free beside it: ',
          )
          const { text } = await build(bench, { move: 'Old chest', at, to: ['garden', 10, 10] })
          expect(text).toContain('Changed: Old chest at garden 10,10: from village 16,17.')
          expect(chestsOn('village').length).toBe(0)
          expect(chestsOn('garden').map(({ id }) => id)).toStrictEqual([old.id])
          await callTool(bench, 'build', { undo: 'b2' })
          expect(chestsOn('village')).toStrictEqual([old])
          expect(chestsOn('garden').length).toBe(0)
          const near = await build(bench, { move: 'Old chest', at, to: ['village', 17, 17] })
          expect(near.text).toContain('Changed: Old chest at village 17,17: from 16,17.')
        },
        PATIENT,
      )

      await it(
        'says who stands where one comes in or begins, and puts no two people on one tile',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { text } = await build(
            bench,
            { person: 'Guard', looks: 'people-merchant', at: ['kitchen', 5, 7], talk: 'Halt!' },
            { thing: 'Rock', looks: 'garden#188', at: ['garden', 11, 11] },
            { thing: 'Breeze', talk: 'Brr!', at: ['kitchen', 6, 7] },
          )
          expect(text).toContain('"Guard" at kitchen 5,7 stands where one comes in from garden.')
          expect(text).toContain('"Rock" at garden 11,11 stands where the hero begins')
          expect(text).not.toContain('"Breeze" at kitchen 6,7 stands')
          expect(text).toContain('One can walk through Guard; "blocks": true changes that.')
          const more = await build(bench, { person: 'Second guard', at: ['kitchen', 5, 7] })
          expect(more.text).toContain('changes[0].at: 5,7 on kitchen is where "Guard" is.')
          const solid = { person: 'Third guard', looks: 'people-merchant', at: ['kitchen', 7, 6], blocks: true }
          expect((await build(bench, solid)).text).not.toContain('One can walk through')
          const away = await build(bench, { move: 'Guard', to: ['kitchen', 4, 6] })
          expect(away.text).not.toContain(' stands where ')
          expect(away.text).not.toContain('One can walk through')
          const looks = await build(
            bench,
            { person: 'Dragon', looks: 'dragon' },
            { thing: 'Vase', looks: 'garden:Vase' },
          )
          expect(looks.text).toContain('the game has no figure "dragon". ')
          expect(looks.text.match(/"keep_picture"/g)?.length).toBe(2)
        },
        PATIENT,
      )

      await it(
        'removes one from its place or altogether, but nothing that is still needed',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await build(bench, CHEST, CAKE)
          const needed = await build(bench, { remove: 'Honey cake' }, { remove: 'the old chest is open' })
          expect(needed.isRefused).toBe(true)
          expect(needed.text).toContain('"Honey cake" is still needed by Old chest')
          expect(needed.text).toContain('"the old chest is open" is still needed by Old chest')
          expect((await build(bench, { remove: 'Child' })).text).toContain('"Child" is who one plays.')
          const one = await build(bench, { remove: 'Old chest', at: ['village', 16, 17] })
          expect(one.text).toContain('Gone: "Old chest" at village 16,17.')
          const last = await build(bench, { remove: 'Old chest', at: ['village', 14, 17] })
          expect(last.text).toContain('Old chest is on no map now, and still in the library.')
          const all = [{ remove: 'Old chest' }, { remove: 'Honey cake' }, { remove: 'the old chest is open' }]
          expect((await build(bench, ...all)).text).toContain(
            'Gone: the game remembers "the old chest is open" · item "Honey cake" · Old chest (thing).',
          )
          expect(projectIn(folder).flags).toStrictEqual(projectIn('../../games/harvest').flags)
          await callTool(bench, 'build', { undo: 'b4' })
          expect(thingIn(folder, 'Old chest')?.states?.length).toBe(1)
        },
        PATIENT,
      )
    })
  })
}
