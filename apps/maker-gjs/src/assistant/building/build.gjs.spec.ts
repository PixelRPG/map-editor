/** What a model builds, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import {
  type ActionData,
  blockBodies,
  type EntityDefinition,
  type GameProjectData,
  type MapData,
} from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { FolderDigest } from '../../services/folder-digest.ts'
import { GameHolds } from '../../services/game-holds.ts'
import { benchAt, fakeBus, harvestCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'
import { helpAbout, TOPICS } from './build-help.ts'
import { KINDS } from './changes.ts'

const PATIENT = { timeout: 60_000 }

const readJson = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
const gameIn = (folder: string): { project: GameProjectData; village: MapData } => ({
  project: readJson(`${folder}/game-project.json`),
  village: readJson(`${folder}/maps/village.json`),
})
const personIn = (folder: string, name: string) =>
  gameIn(folder).project.entityLibrary?.find((entity) => entity.name === name)

const build = (bench: Workbench, input: unknown) => callTool(bench, 'build', input)
const talkOf = async (bench: Workbench, of: string) =>
  (await callTool(bench, 'look_at_game', { part: 'talks', of })).text

/** What a play tells, and the name it is kept by. */
async function playedWith(bench: Workbench, input: object): Promise<readonly [text: string, moment?: string]> {
  const { text } = await callTool(bench, 'play', input)
  return [text, /Kept as "(m\d+)"/.exec(text)?.[1]]
}

/** The ids a save can know of what somebody says. */
function idsOf(entity?: EntityDefinition) {
  const actions = (entity?.components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[]
  const all = (list: readonly ActionData[]): ActionData[] =>
    list.flatMap((step) => [step, ...blockBodies(step).flatMap(all)])
  const asks = all(actions).filter((step) => step.type === 'ask')
  return {
    once: all(actions).flatMap(({ once, id }) => (once ? [id] : [])),
    ask: asks.map(({ id }) => id),
    answers: asks.flatMap(({ options }) => options.map(({ id }) => id)),
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('build', async () => {
      const [miller, baker] = [KINDS.person.example, KINDS.change.example]

      await it(
        'makes somebody who then says in the game what was written, and takes all of it back as one',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const { text, isRefused } = await build(bench, { why: 'a miller', changes: [miller, baker] })
          expect(isRefused).toBe(false)
          expect(text.startsWith('a miller. Done as b1; {"undo": "b1"} takes it back.\n')).toBe(true)
          expect(text).toContain('New: the game remembers "the wheel turns" · Miller (person) at village 14,16.')
          expect(text).toContain('Changed: Baker (person): talk.')
          expect(text).toContain('M Miller, talks: 14,16')
          expect(text).toContain('The Checkup says since then:')

          // From the files, as whoever opens the game next.
          const next = await benchAt(folder)
          const talk = (has: object) =>
            callTool(next, 'play', { map: 'village', at: [14, 17], ...has, do: ['talk Miller'] })
          expect((await talk({})).text).toContain('My wheel stands still.')
          expect((await talk({ has: { flour: 1 } })).text).toContain('Then the wheel turns again!')
          expect(await talkOf(next, 'Baker')).toContain('\n0 {"when":{"with":"Beetle"},"say":"What a big beetle!"}\n1 ')

          const shipped = gameIn('../../games/harvest')
          await build(next, { why: 'only to have it written once', changes: [{ change: 'Miller', moves: 'wander' }] })
          const back = await build(next, { undo: 'b2' })
          expect(back.text).toContain('Changed: Miller (person): moves.')
          const undone = await build(next, { undo: 'b1' })
          expect(undone.text).toContain('Gone: the game remembers "the wheel turns" · Miller (person).')
          expect(undone.text).toContain('\nNo longer: ')
          const now = gameIn(folder)
          expect(now.project.entityLibrary).toStrictEqual(shipped.project.entityLibrary)
          expect(now.project.flags).toStrictEqual(shipped.project.flags)
          expect(now.village.objectPlacements).toStrictEqual(shipped.village.objectPlacements)
        },
        PATIENT,
      )

      await it(
        'does nothing when one part is wrong, and names all that is',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = new FolderDigest().of(folder)
          const { text, isRefused } = await build(bench, {
            why: 'much at once',
            changes: [
              miller,
              { person: 'Baker', talk: 'Hm' },
              {
                person: 'Smith',
                looks: 'people-marchant',
                at: ['Village square', 8, 12],
                talk: { say: 'Hm', take: 'flouer' },
              },
              { change: 'Bakre', talk: 'Hm' },
            ],
          })
          const lines = text.split('\n')
          expect(isRefused).toBe(true)
          expect(lines.map((line) => line.split(':')[0])).toStrictEqual([
            'changes[1].person',
            'changes[2].looks',
            'changes[2].talk.take',
            'changes[3].change',
            'Nothing was changed.',
          ])
          expect(lines[0]).toContain('there is a person "Baker" already')
          expect(lines[1]).toContain('Figures: people-merchant, ')
          expect(lines[3]).toContain('There are: Baker, ')
          expect(new FolderDigest().of(folder)).toBe(before)
        },
        PATIENT,
      )

      await it(
        'puts nobody into a wall, and tells where there is room',
        async () => {
          const bench = await benchAt(harvestCopy())
          const at = async (place: unknown) =>
            (await build(bench, { why: 'a place', changes: [{ person: 'Smith', at: place }], only_try: true })).text
          expect(await at(['village', 12, 12])).toContain('changes[0].at: 12,12 on village is a wall. Free beside it: ')
          expect(await at(['village', 14, 12])).toContain('where "Boy with a flute" is. Free beside it: ')
          expect(await at(['village', 99, 1])).toContain('99,1 is not on village: columns 0 to 33, rows 0 to 25')
          expect(await at(['vilage', 1, 1])).toContain('there is no map "vilage". Maps: Village square')
          // Somebody stands there at the feast only.
          expect(await at(['village', 13, 16])).toContain('At times "Plum at the feast" is at village 13,16 as well')
          const later = [{ person: 'Later', at: ['village', 14, 12], only_while: { memory: 'feast-on' } }]
          const { text } = await build(bench, { why: 'instead of the boy', changes: later, only_try: true })
          expect(text).toContain('At times "Boy with a flute" is at village 14,12 as well')
          expect(await at([1, 2])).toContain('expected ["map", column, row], not [1,2]')
        },
        PATIENT,
      )

      await it(
        'only tries when it is asked to',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = new FolderDigest().of(folder)
          const { text } = await build(bench, { why: 'a miller', changes: [miller], only_try: true })
          expect(text.startsWith('a miller. Only tried, nothing was changed.\n')).toBe(true)
          expect(text).toContain('M Miller, talks: 14,16')
          expect(new FolderDigest().of(folder)).toBe(before)
          expect(await talkOf(bench, 'Miller')).toContain('there is nobody and nothing called "Miller"')
        },
        PATIENT,
      )

      await it(
        'changes only the one that stands there when a place is said',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const library = personIn(folder, 'Carrot')
          const [tree, house] = [
            ['village', 6, 22],
            ['village', 22, 4],
          ]
          const change = { change: 'Carrot', at: tree, talk: 'Hihi!' }
          expect((await build(bench, { why: 'it laughs', changes: [change] })).text).toContain(
            'Changed: Carrot at village 6,22: talk.',
          )
          expect(await talkOf(bench, 'Carrot at village 6,22')).toContain('0 {"say":"Hihi!"}')
          expect(await talkOf(bench, `Carrot at village ${house[1]},${house[2]}`)).not.toContain('Hihi!')
          expect(personIn(folder, 'Carrot')).toStrictEqual(library)
          const everywhere = await build(bench, { why: 'all laugh', changes: [{ change: 'Carrot', talk: 'Haha!' }] })
          expect(everywhere.text).toContain('Carrot still says something else at ')
        },
        PATIENT,
      )

      await it(
        'keeps what a save knows when a talk is written anew: what was said once, a question and its answers',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const [first] = await playedWith(bench, { do: ['talk Granny', 'choose Not yet'] })
          expect(first).toContain('Good morning, my dear!')
          const ids = () => idsOf(personIn(folder, 'Granny'))
          const known = ids()
          const rows = [
            { once: true, say: ['Good morning, dear child! The feast is tonight.', 'Look, the garden is empty!'] },
            {
              ask: 'Will you help me with the cake?',
              answers: [
                { answer: 'Yes, of course!', say: 'Wonderful!', set: 'Granny waits for the cake things' },
                { answer: 'Not now', say: 'That is fine.', escape: true },
              ],
            },
          ]
          const { text } = await build(bench, { why: 'other words', changes: [{ change: 'Granny', talk: rows }] })
          expect(text.split('\n').at(-1)).toBe('Next: play {"map":"garden","do":["talk Granny"]}')
          const { once, ask, answers } = ids()
          expect({ once, ask, answers }).toStrictEqual({ once: known.once, ask: known.ask, answers: known.answers })
          // Whoever has heard it goes on where they were, and hears only the question.
          const [later] = await playedWith(bench, { from: 'm1', do: ['talk Granny'] })
          expect(later).not.toContain('dear child')
          expect(later).toContain('Will you help me with the cake?')
          expect((await playedWith(bench, { do: ['talk Granny'] }))[0]).toContain('dear child')
        },
        PATIENT,
      )

      await it(
        'says what is only half there: a memory nobody sets, and one nobody asks for',
        async () => {
          const bench = await benchAt(harvestCopy())
          const change = (talk: unknown) => build(bench, { why: 'a hint', changes: [{ change: 'Baker', talk }] })
          const row = { when: 'the mill turns', say: 'It turns!' }
          const asked = await change({ 'before 0': row })
          expect(asked.isRefused).toBe(false)
          expect(asked.text).toContain('No step in the game remembers “the mill turns”.')
          // Said once, and not with every call that comes after it.
          expect((await change({ 'before 0': { when: { gold: 500 }, say: 'Rich!' } })).text).not.toContain(
            'remembers “the mill turns”',
          )
          const both = await change({ 0: { when: { gold: 500 }, say: 'Rich!', set: 'the mill turns' } })
          expect(both.text).not.toContain('Nobody')
          expect(both.text).not.toContain('No step')
          expect((await change({ 1: null })).text).toContain(
            'Nobody asks for "the mill turns" yet, and Baker in bakery sets it.',
          )
        },
        PATIENT,
      )

      await it(
        'takes back only its own part, and nothing that is needed since',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await build(bench, { why: 'one', changes: [{ change: 'Baker', talk: 'One' }] })
          await build(bench, { why: 'two', changes: [{ change: 'Baker', name: { en: 'Old baker' }, moves: 'wander' }] })
          await build(bench, { undo: 'b1' })
          const now = personIn(folder, 'Old baker')
          expect(now?.components.find(({ type }) => type === 'npc-route')?.behavior).toBe('wander')
          expect(await talkOf(bench, 'Old baker')).toContain('The baker has given the apron')
          expect(await talkOf(bench, 'Old baker')).not.toContain('"One"')

          await build(bench, { why: 'a miller', changes: [miller] })
          const asks = { when: { talked_to: 'Miller' }, say: 'You know the miller!' }
          await build(bench, { why: 'who knows them', changes: [{ change: 'Mayor', talk: { 'before 0': asks } }] })
          const { text, isRefused } = await build(bench, { undo: 'b4' })
          expect(isRefused).toBe(true)
          expect(text).toBe('"Miller" is still needed by Mayor in village.\nNothing was changed.')
          expect((await build(bench, { undo: 'b9' })).text).toContain(
            'There is no piece of work "b9". There are: b1, b2, b3, b4, b5.',
          )

          // The same talk again: neither the later one nor half of an undo is what somebody wants.
          await build(bench, { why: 'three', changes: [{ change: 'Merchant at the stall', talk: 'Three' }] })
          await build(bench, { why: 'four', changes: [{ change: 'Merchant at the stall', talk: 'Four' }] })
          const last = await build(bench, { undo: 'b6' })
          expect(last.text).toContain('The same was changed again since "b6": "Merchant at the stall". ')
          expect(await talkOf(bench, 'Merchant at the stall')).toContain('Four')
          await build(bench, { undo: 'b7' })
          expect((await build(bench, { undo: 'b6' })).isRefused).toBe(false)

          // b10 and b11 each put a row above the others.
          const above = (gold: number) => ({
            change: 'Mayor',
            talk: { 'before 0': { when: { gold }, say: `${gold}!` } },
          })
          await build(bench, { why: 'five', changes: [above(500)] })
          await build(bench, { why: 'six', changes: [above(600)] })
          expect((await build(bench, { undo: 'b10' })).text).toContain(
            'The same was changed again since "b10": "Mayor". ',
          )
          await build(bench, { undo: 'b11' })
          expect((await build(bench, { undo: 'b10' })).isRefused).toBe(false)
          expect(await talkOf(bench, 'Mayor')).not.toContain('500!')
        },
        PATIENT,
      )

      await it(
        'gives help while the game is open in the maker, and builds nothing then',
        async () => {
          const folder = harvestCopy()
          const [bus, app] = [fakeBus(), new GameHolds(() => names)]
          const names = bus()
          await app.open(`${folder}/game-project.json`)
          const bench = await benchAt(folder, 'none', bus())
          const { text, isRefused } = await build(bench, { help: 'person' })
          expect(isRefused).toBe(false)
          expect(text).toContain('- "looks": ')
          for (const topic of TOPICS) expect(helpAbout([topic]).length).toBeGreaterThan(200)
          const several = (await build(bench, { help: ['person', 'door', 'talk', 'door'] })).text
          expect(several.match(/^\{"(person|door)": /gm)).toStrictEqual(['{"person": ', '{"door": '])
          expect(several).toContain('A talk is words, ')
          expect(several.split('A name is enough for all there is').length).toBe(2)
          const strange = await build(bench, { help: ['person', 'dragon'] })
          expect([strange.isRefused, strange.text.includes(', not dragon')]).toStrictEqual([true, true])
          expect((await build(bench, { why: 'a miller', changes: [miller] })).text).toContain(
            'The game is open in the maker',
          )
        },
        PATIENT,
      )
    })
  })
}
