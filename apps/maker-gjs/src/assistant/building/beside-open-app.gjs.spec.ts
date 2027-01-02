/** What a model builds while the person has the game open in the maker, on a copy of the harvest. */
import { describe, expect, it, on } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'

import { DEFAULT_PROJECT_STORE_IO } from '../../services/project-store-persistence.ts'
import { FolderDigest } from '../../services/folder-digest.ts'
import { besideOpenApp } from '../bench.fixture.ts'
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
        'refuses what the open maker does not take from it yet, and says what that is',
        async () => {
          const app = await besideOpenApp()
          const before = [inMemory(app), new FolderDigest().of(app.folder)]
          const miller = { person: 'Miller', looks: 'people-merchant', at: ['village', 14, 16], talk: 'Good morning!' }
          const meadow = { map: 'Mill meadow', size: '16x12', ground: 'garden:Grass' }
          const { text, isRefused } = await build(app, { why: 'a miller', changes: [PATH, miller, meadow] })
          expect(isRefused).toBe(true)
          expect(text).toContain('The game is open in the maker on this computer. While it is, "build" paints on maps')
          expect(text).toContain('This call also changes: "Miller", the map mill-meadow. ')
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
          expect(text).toContain('cannot write what the person did')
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
