/** Names and sizes of maps, and maps that go, on copies of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData, MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { DeletedParts } from '../../services/deleted-parts.ts'
import { deletedPartsDisk } from '../../services/deleted-parts.disk.ts'
import { FolderDigest } from '../../services/folder-digest.ts'
import { benchAt, harvestCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 120_000 }

const readJson = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
const mapIn = (folder: string, id: string): MapData => readJson(`${folder}/maps/${id}.json`)
const projectIn = (folder: string): GameProjectData => readJson(`${folder}/game-project.json`)
const isMapThere = (folder: string, id: string) => GLib.file_test(`${folder}/maps/${id}.json`, GLib.FileTest.EXISTS)
const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'a map', changes })
/** The answer, which has to be none of a refusal. */
async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}
async function refused(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? '' : text).toBe('')
  return text
}
async function undone(bench: Workbench, undo: string): Promise<void> {
  const { text, isRefused } = await callTool(bench, 'build', { undo })
  expect(isRefused ? text : '').toBe('')
}

/** The maps the maker offers to bring back when it opens the game. */
function deletedIn(folder: string) {
  const parts = new DeletedParts(deletedPartsDisk())
  parts.open(`${folder}/game-project.json`)
  return parts.list('map')
}

/** A map as it is, whatever the order its tiles and things are written in. */
function inOrder(map: MapData): MapData {
  const layers = map.layers.map(({ sprites = [], ...layer }) => ({
    ...layer,
    sprites: sprites.toSorted((a, b) => a.y - b.y || a.x - b.x),
  }))
  const objectPlacements = map.objectPlacements?.toSorted((a, b) => a.id.localeCompare(b.id))
  return { ...map, layers, ...(objectPlacements && { objectPlacements }) }
}
const thingAt = ({ objectPlacements = [] }: MapData, x: number, y: number) =>
  objectPlacements.find(({ tileX, tileY }) => tileX === x && tileY === y)

const MILL = { map: 'Mill', size: '10x8', ground: 'garden:Grass' }
const WAY = { door: ['garden', 20, 12], to: ['Mill', 5, 6] }
const MILLER = { person: 'Miller', looks: 'people-merchant', at: ['Mill', 2, 2], talk: 'Good morning!' }

export default async () => {
  await on('Gjs', async () => {
    await describe('build: names and sizes of maps', async () => {
      await it(
        'gives the game and a map other names, with the doors that were called as the map',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, MILL, WAY, MILLER)
          const [project, garden] = [projectIn(folder), mapIn(folder, 'garden')]
          const text = await built(
            bench,
            { change: 'Mill', name: { en: 'Old mill', de: 'Alte Mühle' } },
            { change: 'game', name: { en: 'Lost Harvest', de: 'Die verlorene Ernte' } },
            // Both names are understood in the call that changes them.
            { move: 'Miller', to: ['Mill', 3, 3] },
            { thing: 'Sack', looks: 'garden#188', at: ['Old mill', 4, 2] },
          )
          expect(text).toContain('the map mill is called "Old mill" now, not "Mill"')
          expect(text).toContain('the game is called "Lost Harvest" now, not "Runaway Harvest"')
          expect(text).toContain('garden 20,12: name')
          // Nobody sees that on the map, so it is not shown.
          expect(text).not.toContain('Garden (garden), columns')
          const now = projectIn(folder)
          expect(now.maps.at(-1)?.names).toStrictEqual({ de: 'Alte Mühle' })
          expect(now.name).toBe('Lost Harvest')
          expect(now.properties?.['gameTitle.de']).toBe('Die verlorene Ernte')
          expect(mapIn(folder, 'mill').name).toBe('Old mill')
          expect(thingAt(mapIn(folder, 'garden'), 20, 12)?.inline?.names).toStrictEqual({ de: 'Alte Mühle' })
          await undone(bench, 'b2')
          expect(projectIn(folder)).toStrictEqual(project)
          expect(mapIn(folder, 'garden')).toStrictEqual(garden)

          expect(await refused(bench, { change: 'Mill', name: 'Garden' })).toContain('there is a map "Garden" already')
          // A name is free again once another map gave it up in the call.
          await built(bench, { change: 'Garden', name: 'Yard' }, { change: 'Mill', name: 'Garden' })
          await undone(bench, 'b4')
          expect(await refused(bench, { change: 'game', size: '9x9' })).toContain('the game takes: name')
          expect(await refused(bench, { change: 'Mill' })).toContain('says nothing to change')
        },
        PATIENT,
      )

      await it(
        'does not take back a name or a size that was changed again since',
        async () => {
          const bench = await benchAt(harvestCopy())
          await built(bench, { change: 'Garden', name: 'Yard', size: { right: 2 } })
          await built(bench, { change: 'Yard', name: 'Orchard', size: { right: 1 } })
          const { text, isRefused } = await callTool(bench, 'build', { undo: 'b1' })
          expect(isRefused).toBe(true)
          expect(text).toContain('the size of garden')
          expect(text).toContain('the name of garden')
        },
        PATIENT,
      )

      await it(
        'makes a map larger on any side, and what is built on the new part comes in the same call',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const [project, garden] = [projectIn(folder), mapIn(folder, 'garden')]
          const text = await built(
            bench,
            { thing: 'Sack', looks: 'garden#188', at: ['garden', -2, 5], talk: 'Flour.' },
            { paint: 'garden', shapes: { Path: 'line row 6 column -4 to row 6 column 2' } },
            { change: 'Garden', size: { left: 4, bottom: 3 } },
          )
          expect(text).toContain('the map garden: 36 columns, -4 to 31, 27 rows, 0 to 26')
          expect(text).toContain('Garden (garden), columns -4 to 31, rows 0 to 26')
          expect(text).toContain('Path on ')
          const larger = mapIn(folder, 'garden')
          expect([larger.columns, larger.rows, larger.origin]).toStrictEqual([36, 27, { x: -4, y: 0 }])
          const ground = larger.layers[0].sprites ?? []
          expect(new Set(ground.map(({ x, y }) => `${x},${y}`)).size).toBe(36 * 27)
          await undone(bench, 'b1')
          expect(inOrder(mapIn(folder, 'garden'))).toStrictEqual(inOrder(garden))
          expect(projectIn(folder)).toStrictEqual(project)
          await undone(bench, 'b2')
          expect(inOrder(mapIn(folder, 'garden'))).toStrictEqual(inOrder(larger))
        },
        PATIENT,
      )

      await it(
        'does not take new room away again that somebody built on since',
        async () => {
          const bench = await benchAt(harvestCopy())
          await built(bench, { change: 'Garden', size: '36x24' })
          await built(bench, { thing: 'Sack', looks: 'garden#188', at: ['garden', 34, 5], talk: 'Flour.' })
          const { text, isRefused } = await callTool(bench, 'build', { undo: 'b1' })
          expect(isRefused).toBe(true)
          expect(text).toContain('what is on the new part of garden')
        },
        PATIENT,
      )

      await it(
        'cuts a map only when it was said that what is there may go, and brings all of it back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const forest = mapIn(folder, 'forest')
          const cut = { change: 'forest', size: { top: -6 } }
          const seen = new FolderDigest().of(folder)
          const why = await refused(bench, cut)
          expect(why).toContain('changes[0].size: with it would go ')
          expect(why).toContain('painted tiles')
          expect(why).toContain('an area with a name, or a part of it')
          expect(why).toContain('"with_all": true')
          expect(new FolderDigest().of(folder)).toBe(seen)

          const gone = forest.objectPlacements?.filter(({ tileY }) => tileY < 6) ?? []
          await built(bench, { ...cut, with_all: true })
          const smaller = mapIn(folder, 'forest')
          expect([smaller.rows, smaller.origin]).toStrictEqual([24, { x: 0, y: 6 }])
          expect(smaller.objectPlacements?.length).toBe((forest.objectPlacements?.length ?? 0) - gone.length)
          expect(smaller.zones?.[0].cells[0][0]).toBe(6)
          await undone(bench, 'b1')
          expect(inOrder(mapIn(folder, 'forest'))).toStrictEqual(inOrder(forest))
        },
        PATIENT,
      )

      await it(
        'lets somebody walk off the part that goes, before or after it in the call',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, MILL, WAY, MILLER)
          const mill = mapIn(folder, 'mill')
          const text = await built(
            bench,
            { change: 'Mill', size: { left: -3, right: 2 } },
            { move: 'Miller', to: ['Mill', 11, 3] },
          )
          expect(text).toContain('the map mill: 9 columns, 3 to 11, 8 rows, 0 to 7 · ')
          expect(text).toContain('Miller at mill 11,3: from 2,2')
          await undone(bench, 'b2')
          expect(inOrder(mapIn(folder, 'mill'))).toStrictEqual(inOrder(mill))
        },
        PATIENT,
      )

      await it(
        'names whoever would come out or begin on a part that is cut off',
        async () => {
          const bench = await benchAt(harvestCopy())
          const why = await refused(
            bench,
            { change: 'forest', size: { right: -8 }, with_all: true },
            { change: 'garden', size: { left: -12 }, with_all: true },
            { change: 'village', size: '600x2' },
            { change: 'inn', size: { north: 2 } },
            { change: 'bakery', size: { left: -10 } },
          )
          expect(why).toContain('"Way into the forest" at glasshouse 14,23')
          expect(why).toContain('the hero begins on the part that would go')
          expect(why).toContain('"Way out" at kitchen 5,8')
          expect(why).toContain('changes[2].size: expected columns x rows')
          expect(why).toContain('changes[3].size is "24x14", or whole numbers by side')
          expect(why).toContain('would make it 0 x 8')
        },
        PATIENT,
      )
    })

    await describe('build: maps that go', async () => {
      await it(
        'takes a map away with the doors to it, once it was said, and brings all of it back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, MILL, WAY, MILLER)
          const [project, garden, mill] = [projectIn(folder), mapIn(folder, 'garden'), mapIn(folder, 'mill')]
          const why = await refused(bench, { remove: 'Mill' })
          expect(why).toContain(
            'changes[0].remove: with it would go Miller at 2,2; the doors to it would go, "Mill" at garden 20,12.',
          )
          expect(isMapThere(folder, 'mill')).toBe(true)

          const text = await built(bench, { remove: 'Mill', with_all: true })
          expect(text).toContain('Gone: the map Mill (mill) · the door "Mill" to mill 5,6 at garden 20,12.')
          expect(text).toContain('On no map now, and still in the library: Miller.')
          expect(isMapThere(folder, 'mill')).toBe(false)
          expect(thingAt(mapIn(folder, 'garden'), 20, 12)).toBeUndefined()
          await undone(bench, 'b2')
          expect(projectIn(folder)).toStrictEqual(project)
          expect(mapIn(folder, 'garden')).toStrictEqual(garden)
          expect(mapIn(folder, 'mill')).toStrictEqual(mill)
        },
        PATIENT,
      )

      await it(
        'keeps a map it takes away among the deleted ones of the maker, until it is back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, MILL, WAY, MILLER)
          const mill = mapIn(folder, 'mill')
          await callTool(bench, 'build', {
            why: 'a map',
            changes: [{ remove: 'Mill', with_all: true }],
            only_try: true,
          })
          expect(deletedIn(folder)).toStrictEqual([])

          expect(await built(bench, { remove: 'Mill', with_all: true })).toContain('under "Deleted maps"')
          const [kept, ...others] = deletedIn(folder)
          expect(others).toStrictEqual([])
          expect(kept.mapData).toStrictEqual(mill)
          expect(kept.reference.name).toBe('Mill')
          // The door went with it, so the maker has to say that nothing leads there.
          expect(kept.wasLedTo).toBe(true)

          await undone(bench, 'b2')
          expect(deletedIn(folder)).toStrictEqual([])
          // The undo of an undo takes away what was there before, and that is a map somebody had.
          await undone(bench, 'b3')
          expect(deletedIn(folder).map(({ reference }) => reference.id)).toStrictEqual(['mill'])
        },
        PATIENT,
      )

      await it(
        'brings a map back into the file the project names, also where that is not called as the map',
        async () => {
          const folder = harvestCopy()
          await built(await benchAt(folder), MILL)
          const project = projectIn(folder)
          const reference = project.maps.find(({ id }) => id === 'mill')
          if (reference) reference.path = './maps/by-the-river.json'
          GLib.file_set_contents(`${folder}/game-project.json`, JSON.stringify(project))
          GLib.rename(`${folder}/maps/mill.json`, `${folder}/maps/by-the-river.json`)

          const bench = await benchAt(folder)
          await built(bench, { remove: 'Mill' })
          expect(isMapThere(folder, 'by-the-river')).toBe(false)
          await undone(bench, 'b2')
          expect(projectIn(folder).maps.find(({ id }) => id === 'mill')?.path).toBe('./maps/by-the-river.json')
          expect([isMapThere(folder, 'by-the-river'), isMapThere(folder, 'mill')]).toStrictEqual([true, false])
        },
        PATIENT,
      )

      await it(
        'keeps no map that is gone only because the call that made it is taken back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, MILL, WAY, MILLER)
          await undone(bench, 'b1')
          expect(isMapThere(folder, 'mill')).toBe(false)
          expect(deletedIn(folder)).toStrictEqual([])
        },
        PATIENT,
      )

      await it(
        'keeps the map the game begins on, the last one, and one that a talk leads to',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, MILL, { ...MILLER, at: ['garden', 20, 12], talk: { say: 'Come!', go: ['Mill', 5, 5] } })
          const seen = new FolderDigest().of(folder)
          const why = await refused(
            bench,
            { remove: 'Mill', with_all: true },
            { remove: 'Garden', with_all: true, kind: 'map' },
          )
          expect(why).not.toContain('"Miller"')
          expect(why).toContain('changes[1].remove: the game begins on it. {"begin": ')
          expect(await refused(bench, { remove: 'Mill', with_all: true })).toContain(
            'one gets there by "Miller" at garden 20,12, and that would lead nowhere',
          )
          expect(await refused(bench, { remove: 'Miller', with_all: true })).toContain('with_all is for a map')
          expect(new FolderDigest().of(folder)).toBe(seen)
          // Led elsewhere in the same call, after it.
          await built(bench, { remove: 'Mill' }, { change: 'Miller', talk: 'It burned down.' })
          expect(isMapThere(folder, 'mill')).toBe(false)
        },
        PATIENT,
      )
    })
  })
}
