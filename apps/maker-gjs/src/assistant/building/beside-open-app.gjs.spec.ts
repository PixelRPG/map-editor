/** What a model builds while the person has the game open in the maker, on a copy of the harvest. */
import { describe, expect, it, on } from '@gjsify/unit'
import { isGameSystemOn, type MapData } from '@pixelrpg/engine'

import { MAX_ENTRIES } from '../../services/built-entries.ts'
import { DEFAULT_PROJECT_STORE_IO } from '../../services/project-store-persistence.ts'
import { FolderDigest } from '../../services/folder-digest.ts'
import { besideOpenApp } from '../bench.fixture.ts'
import { MAX_NEW_MAPS } from '../../services/step-maps.ts'
import { callTool } from '../tool-list.ts'

const PATIENT = { timeout: 60_000 }

type Beside = Awaited<ReturnType<typeof besideOpenApp>>

const build = (app: Beside, input: unknown) => callTool(app.bench, 'build', input)
const placeOf = ({ store }: Beside, id: string, mapId = 'village') => {
  const thing = store.mapNow(mapId)?.objectPlacements?.find((one) => one.id === id)
  return thing && [thing.tileX, thing.tileY]
}
const inFile = ({ folder }: Beside, mapId: string): MapData => {
  const bytes = DEFAULT_PROJECT_STORE_IO.readBinary(`${folder}/maps/${mapId}.json`)
  return JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array()))
}
const inMemory = ({ store }: Beside) => JSON.stringify(store.mapDatas())

const PATH = { paint: 'village', letters: { c: 'Cobbles' }, block: { at: 'row 20 column 4', rows: ['ccc', 'c.c'] } }
const MAYOR = { move: 'Mayor', to: ['garden', 12, 12] }
const FLOUR = { list: 'items', id: 'x', before: null, after: { id: 'x', name: 'Flour', kind: 'thing' } }
const MILLER = { person: 'Miller', looks: 'people-merchant', at: ['village', 14, 16], talk: 'Good morning!' }
const CAVE = { map: 'Mill cave', size: '16x12', ground: 'garden:Grass' }
const BOY = { remove: 'Boy with a flute', at: ['village', 14, 12] }

/** Lets `meanwhile` happen after the app has saved and before it is asked to build. */
function between(meanwhile: () => boolean) {
  let asked = 0
  return {
    get isPaused() {
      return ++asked === 2 && meanwhile()
    },
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('build while the game is open in the maker', async () => {
      await it(
        'paints, moves and removes in the app, and the assistant takes it back as one',
        async () => {
          const app = await besideOpenApp()
          // Not in the file yet: the assistant has to see it all the same.
          app.store.changePlacement('village', 'p-mayor', (now) => ({ ...now, tileX: 20 }))
          const before = inMemory(app)

          const tried = await build(app, { why: 'a path', only_try: true, changes: [PATH, MAYOR, BOY] })
          expect([tried.isRefused, inMemory(app) === before, app.said.length]).toStrictEqual([false, true, 0])

          const { text, isRefused } = await build(app, { why: 'a path', changes: [PATH, MAYOR, BOY] })
          expect(isRefused).toBe(false)
          expect(text.startsWith('a path. Done as b1; {"undo": "b1"} takes it back.\n')).toBe(true)
          expect([placeOf(app, 'p-mayor'), placeOf(app, 'p-mayor', 'garden')]).toStrictEqual([undefined, [12, 12]])
          expect(placeOf(app, 'p-flute-boy')).toBe(undefined)
          expect(app.said.map(({ words }) => words)).toStrictEqual(['An assistant built: a path'])
          // What it looks at next is the file.
          expect(inFile(app, 'garden').objectPlacements?.some(({ id }) => id === 'p-mayor')).toBe(true)

          const back = await build(app, { undo: 'b1' })
          expect(back.text.startsWith('Taken back: a path. Done as b2; ')).toBe(true)
          expect([placeOf(app, 'p-mayor'), placeOf(app, 'p-flute-boy')]).toStrictEqual([
            [20, 11],
            [14, 12],
          ])
          expect((await build(app, { undo: 'b2' })).isRefused).toBe(false)
          expect(app.said.slice(1).map(({ words }) => words)).toStrictEqual([
            'An assistant took back: a path',
            'An assistant built: a path',
          ])
        },
        PATIENT,
      )

      await it(
        'brings somebody new with talk, item and task, takes them back, and brings them again',
        async () => {
          const app = await besideOpenApp()
          const standing = () => JSON.stringify(app.store.mapDatas().map(({ objectPlacements }) => objectPlacements))
          const before = standing()
          const has = () => {
            const { entityLibrary = [], items = [], tasks = [] } = app.store.data ?? {}
            return [entityLibrary, items, tasks].map((list) =>
              list.some((one) =>
                /^(Miller|Flour bag|Help the miller)$/.test('title' in one ? `${one.title}` : one.name),
              ),
            )
          }
          const changes = [
            { item: 'Flour bag', looks: 'garden#237' },
            { ...MILLER, talk: { say: 'Good morning!', give: 'Flour bag', set: 'the mill turns' } },
            { task: 'Help the miller', done: 'the mill turns' },
          ]
          const tried = await build(app, { why: 'a miller', only_try: true, changes })
          expect([tried.text.split('\n')[0], has()]).toStrictEqual([
            'a miller. Only tried, nothing was changed.',
            [false, false, false],
          ])

          expect((await build(app, { why: 'a miller', changes })).text.split('\n')[0]).toContain('Done as b1')
          expect(has()).toStrictEqual([true, true, true])
          expect(app.said.map(({ words }) => words)).toStrictEqual(['An assistant built: a miller'])
          expect((await build(app, { undo: 'b1' })).isRefused).toBe(false)
          expect([has(), standing() === before]).toStrictEqual([[false, false, false], true])
          expect((await build(app, { undo: 'b2' })).isRefused).toBe(false)
          expect(has()).toStrictEqual([true, true, true])
        },
        PATIENT,
      )

      await it(
        'makes a map with somebody on it and the door there and back, takes it back, and makes it again',
        async () => {
          const app = await besideOpenApp()
          // The tiles of a layer may lie in another order after an Undo.
          const standing = () =>
            JSON.stringify(app.store.mapDatas().map(({ id, objectPlacements }) => [id, objectPlacements]))
          const before = standing()
          const changes = [
            CAVE,
            { ...MILLER, at: ['Mill cave', 4, 4] },
            { door: ['village', 14, 16], to: ['Mill cave', 2, 2] },
          ]
          const made = await build(app, { why: 'a cave', changes })
          expect(made.text.split('\n')[0]).toBe('a cave. Done as b1; {"undo": "b1"} takes it back.')
          const written = () => inFile(app, 'mill-cave').objectPlacements?.length
          expect([app.store.data?.maps.at(-1)?.name, written()]).toStrictEqual(['Mill cave', 2])
          expect(app.store.maps.mapsLeadingTo('mill-cave').length).toBe(1)
          const now = standing()

          expect((await build(app, { undo: 'b1' })).isRefused).toBe(false)
          expect(standing() === before).toBe(true)
          expect(DEFAULT_PROJECT_STORE_IO.exists(`${app.folder}/maps/mill-cave.json`)).toBe(false)
          expect(app.store.maps.mapsToBringBack()).toStrictEqual([])
          expect((await build(app, { undo: 'b2' })).isRefused).toBe(false)
          expect([standing() === now, written()]).toStrictEqual([true, 2])

          // Somebody works there, so it is theirs by now.
          app.store.maps.renameMap('mill-cave', 'My cave')
          const refused = await build(app, { undo: 'b1' })
          expect([refused.isRefused, app.store.data?.maps.at(-1)?.name]).toStrictEqual([true, 'My cave'])
        },
        PATIENT,
      )

      await it(
        'switches on the tasks for the first one, and leaves them on when it takes that back',
        async () => {
          const app = await besideOpenApp({ game: 'blank-starter' })
          const now = () => [isGameSystemOn(app.store.data, 'tasks'), app.store.tasks().length]
          expect(now()).toStrictEqual([false, 0])
          const made = await build(app, { why: 'a rest', changes: [{ task: 'Rest', done: 'you have slept' }] })
          expect([made.text.split('\n')[0], made.isRefused]).toStrictEqual([
            'a rest. Done as b1; {"undo": "b1"} takes it back.',
            false,
          ])
          expect(now()).toStrictEqual([true, 1])
          expect((await build(app, { undo: 'b1' })).isRefused).toBe(false)
          expect(now()).toStrictEqual([true, 0])
        },
        PATIENT,
      )

      await it(
        'changes somebody who is there, and leaves what the person changed of them meanwhile',
        async () => {
          const app: Beside = await besideOpenApp(
            between(() => {
              const mayor = app.store.data?.entityLibrary?.find(({ name }) => name === 'Mayor')
              if (mayor) app.store.upsertEntity({ ...mayor, name: 'Old mayor' }, 'objects')
              return false
            }),
          )
          const { text, isRefused } = await build(app, {
            why: 'a new greeting',
            changes: [{ change: 'Mayor', talk: 'Welcome back!' }],
          })
          expect([text.split('\n')[0], isRefused]).toStrictEqual([
            'a new greeting. Done as b1; {"undo": "b1"} takes it back.',
            false,
          ])
          const mayor = app.store.data?.entityLibrary?.find(({ name }) => name === 'Old mayor')
          expect(JSON.stringify(mayor)).toContain('Welcome back!')
        },
        PATIENT,
      )

      await it(
        'refuses what the open maker does not take from it yet, and says what that is',
        async () => {
          const app = await besideOpenApp()
          const before = [inMemory(app), new FolderDigest().of(app.folder)]
          const meadow = { change: 'garden', size: { right: 2 } }
          const gone = { remove: 'Boy with a flute' }
          const { text, isRefused } = await build(app, { why: 'a miller', changes: [PATH, MILLER, meadow, gone, CAVE] })
          expect(isRefused).toBe(true)
          expect(text).toContain(
            'The game is open in the maker on this computer. While it is, "build" makes maps and paints',
          )
          expect(text).toContain('This call also changes: deleting "Boy with a flute", the size of a map. ')

          const many = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => ({
            item: `Flour bag ${i}`,
            looks: 'garden#237',
          }))
          expect((await build(app, { why: 'flour', changes: many })).text).toContain(
            'This call changes 51 people, things, items, tasks and flags. While the game is open in the maker, one call changes at most 50.',
          )
          const maps = Array.from({ length: MAX_NEW_MAPS + 1 }, (_, i) => ({ ...CAVE, map: `Cave ${i}` }))
          expect((await build(app, { why: 'caves', changes: maps })).text).toContain(
            `one call makes at most ${MAX_NEW_MAPS} maps with 300000 tiles in all.`,
          )
          expect([inMemory(app), new FolderDigest().of(app.folder), app.said.length]).toStrictEqual([...before, 0])
          // And nothing is left that could be taken back.
          expect((await build(app, { undo: 'b1' })).text).toContain('There is no piece of work "b1"')
        },
        PATIENT,
      )

      await it(
        'does nothing when the person pauses it, or changes the same, while it works it out',
        async () => {
          const paused = await besideOpenApp(between(() => true))
          const before = inMemory(paused)
          const refused = await build(paused, { why: 'a path', changes: [PATH] })
          expect(refused.text).toContain('The person has paused the assistant in the maker')
          expect([refused.isRefused, inMemory(paused) === before, paused.said.length]).toStrictEqual([true, true, 0])

          const app: Beside = await besideOpenApp(
            between(() => {
              app.store.changePlacement('village', 'p-mayor', (now) => ({ ...now, tileX: 20 }))
              return false
            }),
          )
          const late = await build(app, { why: 'a path', changes: [PATH, MAYOR] })
          expect(late.text).toContain(
            'The person just changed the same in the maker: Mayor. Look again, then call again.',
          )
          expect(placeOf(app, 'p-mayor')).toStrictEqual([20, 11])
          const cobbles = app.store.mapNow('village')?.layers.flatMap(({ sprites = [] }) => sprites)
          expect(cobbles?.length).toBe(inFile(app, 'village').layers.flatMap(({ sprites = [] }) => sprites).length)
          // Without what was in the way.
          expect((await build(app, { why: 'a path', changes: [PATH, MAYOR] })).isRefused).toBe(false)
        },
        PATIENT,
      )

      await it(
        'does nothing while what the person did cannot be written',
        async () => {
          const app = await besideOpenApp({ isDiskFull: true })
          app.store.changePlacement('village', 'p-mayor', (now) => ({ ...now, tileX: 20 }))
          const { text, isRefused } = await build(app, { why: 'a path', changes: [PATH] })
          expect(isRefused).toBe(true)
          expect(text).toContain('cannot write: the folder of the game')
          expect(app.said.length).toBe(0)
        },
        PATIENT,
      )

      await it('takes nothing over the bus that is no step', async () => {
        const app = await besideOpenApp()
        const name = (await import('../../services/game-holds.ts')).openNameOf(app.path)
        const step = { why: 'x', painted: [], places: [] }
        const paint = { mapId: 'village', cells: [], sheets: { come: [], go: [] }, layers: { come: [], go: [] } }
        for (const wrong of [
          null,
          { ...step, why: 1 },
          { ...step, places: [{ mapId: 'village', id: 'x', before: null, after: null }] },
          { ...step, places: [{ mapId: 'village', id: 'x', before: null, after: { id: 'x' } }] },
          { ...step, records: [{ list: 'credits', id: 'x', before: null, after: { id: 'x' } }] },
          { ...step, records: [{ list: 'items', id: 'x', before: null, after: { id: 'y' } }] },
          { ...step, records: [{ list: 'items', id: 'x', before: null, after: { id: 'x' } }] },
          { ...step, records: [FLOUR], systems: ['nothing'] },
          { ...step, maps: [{ id: 'x', before: null, after: null }] },
          { ...step, maps: [{ id: 'x', before: null, after: { reference: { id: 'y' }, data: { id: 'x' } } }] },
          { ...step, maps: [{ id: 'x', before: null, after: { reference: { id: 'x' }, data: { id: 'x' } } }] },
          { ...step, painted: [{ ...paint, sheets: {} }] },
          { ...step, painted: [{ ...paint, cells: [{ layerId: 'layer_ground', tileX: 1.5, tileY: 1 }] }] },
          { ...step, painted: [{ ...paint, layers: { come: [{ id: 3 }], go: [] } }] },
        ]) {
          const outcome = await app.door.answer(JSON.stringify({ do: 'build', step: wrong }), name)
          expect(outcome).toStrictEqual({ problem: { kind: 'size' } })
        }
      })
    })
  })
}
