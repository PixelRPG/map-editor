/** New maps and the ways between them, on copies of the templates. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData, MapData, ObjectPlacement } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'
import type { SceneRect } from '@pixelrpg/gjs/atlas-geometry'
import { closeness, layMaps } from '@pixelrpg/gjs/atlas-layout'

import { FolderDigest } from '../../services/folder-digest.ts'
import { buildAtlasScenes } from '../../services/project-loader.ts'
import { isSameRoom } from '../../services/room-behind.ts'
import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 120_000 }

const readJson = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
const mapIn = (folder: string, id: string): MapData => readJson(`${folder}/maps/${id}.json`)
const projectIn = (folder: string): GameProjectData => readJson(`${folder}/game-project.json`)
const isMapThere = (folder: string, id: string) => GLib.file_test(`${folder}/maps/${id}.json`, GLib.FileTest.EXISTS)
const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'a way', changes })
/** The answer, which has to be none of a refusal. */
async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}

/** Where a door on a tile leads. */
function leadsFrom({ objectPlacements = [] }: MapData, x: number, y: number) {
  const door = objectPlacements.find(({ tileX, tileY }) => tileX === x && tileY === y)
  const to = door?.inline?.components.find(({ type }) => type === 'teleport')
  return to && [to.targetMapId, to.targetTileX, to.targetTileY, to.facing]
}

const MILL = { map: 'Mill', size: '10x8', ground: 'garden:Grass' }
/** A house of the village with nobody behind its door, painted where there is grass. */
const HOUSE = { paint: 'village', shapes: { nothing: 'box row 17-23 column 26-32', Bakery: 'dots row 17 column 26' } }
const MORNING = { en: 'Good morning!', de: 'Guten Morgen!' }
const DOOR = { door: ['village', 30, 22], to: ['Mill', 5, 6] }

export default async () => {
  await on('Gjs', async () => {
    await describe('build: maps and doors', async () => {
      await it(
        'makes a map, a house on another one and the way in and out, as one thing that is taken back as one',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const [project, village] = [projectIn(folder), mapIn(folder, 'village')]
          const text = await built(
            bench,
            DOOR,
            { person: 'Miller', looks: 'people-merchant', at: ['Mill', 2, 2], talk: { say: MORNING } },
            HOUSE,
            MILL,
          )
          expect(text).toContain(
            'the map Mill (mill), 10 columns, 8 rows, with the door "Village square" to village 30,23 at 5,7',
          )
          expect(text).toContain('Bakery door 30,22')
          expect(text).toContain('"do":["walk 30,22"]')
          expect(text).not.toContain('Nothing leads to')
          const mill = mapIn(folder, 'mill')
          expect(leadsFrom(mapIn(folder, 'village'), 30, 22)).toStrictEqual(['mill', 5, 6, 'up'])
          expect(leadsFrom(mill, 5, 7)).toStrictEqual(['village', 30, 23, 'down'])
          expect(mill.layers.map(({ plane }) => plane)).toStrictEqual(['ground', 'hero', 'overlay'])
          expect(mill.floor !== undefined).toBe(true)
          // Each tile on a line of its own, as the other maps of the game have them.
          const file = new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/mill.json`)[1])
          expect(file.match(/^ {8}\{ "x": .*\},?$/gm)?.length).toBe(
            mill.layers.flatMap((one) => one.sprites ?? []).length,
          )
          expect(projectIn(folder).maps.at(-1)).toStrictEqual({
            ...{ id: 'mill', path: './maps/mill.json', type: 'map', name: 'Mill' },
          })

          const went = await callTool(bench, 'play', { map: 'village', do: ['walk 30,22', 'walk 5,7'] })
          expect(went.text).toContain('now on mill 5,6')
          expect(went.text).toContain('now on village 30,23')

          await callTool(bench, 'build', { undo: 'b1' })
          expect(isMapThere(folder, 'mill')).toBe(false)
          expect(projectIn(folder)).toStrictEqual(project)
          expect(isSameRoom(mapIn(folder, 'village'), village)).toBe(true)
          // An undo is taken back as well.
          await callTool(bench, 'build', { undo: 'b2' })
          expect(mapIn(folder, 'mill')).toStrictEqual(mill)
        },
        PATIENT,
      )

      await it(
        'takes a meadow and the house on it back as one, though each leads to the other',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const project = projectIn(folder)
          const maps = [{ ...MILL, map: 'Yard' }, MILL]
          const toYard = { door: ['village', 20, 24], to: ['Yard', 2, 3] }
          await built(bench, ...maps, toYard, { door: ['Yard', 6, 3], to: ['Mill', 5, 6] })
          const sack = { thing: 'Sack', looks: 'garden#188', at: ['Mill', 3, 3], talk: 'Flour.' }
          const text = await built(bench, { ...sack, only_while: 'the mill turns' })
          expect(text).toContain('Not there as the game begins, so not shown: Sack at mill 3,3')
          const kept = await callTool(bench, 'build', { undo: 'b1' })
          expect(kept.text).toContain('it would go with it: Sack at 3,3.')
          expect(kept.text).not.toContain('one still gets by')
          expect(isMapThere(folder, 'yard') && isMapThere(folder, 'mill')).toBe(true)
          await callTool(bench, 'build', { undo: 'b2' })
          const undone = await callTool(bench, 'build', { undo: 'b1' })
          expect(undone.isRefused ? undone.text : '').toBe('')
          expect(isMapThere(folder, 'yard') || isMapThere(folder, 'mill')).toBe(false)
          expect(projectIn(folder)).toStrictEqual(project)
        },
        PATIENT,
      )

      await it(
        'puts a new map beside the one its door is on, as far from it as is usual there',
        async () => {
          const bench = await benchAt(harvestCopy())
          const usual = closeness(buildAtlasScenes(bench.store.mapDatas()))
          await built(bench, { ...MILL, map: 'Yard', size: '30x20' }, MILL, HOUSE, DOOR)
          const scenes = buildAtlasScenes(bench.store.mapDatas())
          // No map of the harvest is drawn farther from the others than before.
          expect(Math.abs(closeness(scenes) - usual) < 0.1).toBe(true)
          const laid = layMaps(scenes, usual)
          const card = (id: string) => laid[scenes.findIndex((one) => one.id === id)]
          const apart = (one: SceneRect, other: SceneRect) =>
            Math.max(
              Math.max(one.x, other.x) - Math.min(one.x + one.w, other.x + other.w),
              Math.max(one.y, other.y) - Math.min(one.y + one.h, other.y + other.h),
            )
          for (const one of [card('mill'), card('yard')]) {
            expect(laid.filter((other) => other !== one && apart(one, other) < 4)).toStrictEqual([])
          }
          expect(apart(card('mill'), card('village')) < 12).toBe(true)
        },
        PATIENT,
      )

      await it(
        'does not take back a map that somebody built on since, and says what would go with it',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, MILL)
          await built(bench, { thing: 'Sack', looks: 'garden#188', at: ['Mill', 3, 3], talk: 'Flour.' })
          await built(bench, { paint: 'Mill', shapes: { 'garden:Path': 'line row 5 column 2 to row 5 column 6' } })
          await built(bench, HOUSE, { ...DOOR, back: false })
          const seen = new FolderDigest().of(folder)
          for (const more of [{}, { only_try: true }]) {
            const { text, isRefused } = await callTool(bench, 'build', { undo: 'b1', ...more })
            expect(isRefused).toBe(true)
            expect(text).toContain('it would go with it: Sack at 3,3 · ')
            expect(text).toContain('painted tiles')
            expect(text).toContain('"Mill" at village 30,22')
          }
          expect(new FolderDigest().of(folder)).toBe(seen)
          for (const undo of ['b4', 'b3', 'b2']) await callTool(bench, 'build', { undo })
          const { text, isRefused } = await callTool(bench, 'build', { undo: 'b1', only_try: true })
          expect(isRefused ? text : '').toBe('')
          expect(isMapThere(folder, 'mill')).toBe(true)
          await callTool(bench, 'build', { undo: 'b1' })
          expect(isMapThere(folder, 'mill')).toBe(false)
        },
        PATIENT,
      )

      await it(
        'makes the room behind a door of a game with the starter’s sheet',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const text = await built(bench, { door: ['blank-scene', 10, 6], room: { en: 'Hut' } })
          expect(text).toContain('the map Hut (hut), 8 columns, 8 rows')
          const [out, room] = [mapIn(folder, 'blank-scene'), mapIn(folder, 'hut')]
          expect(leadsFrom(out, 10, 6)).toStrictEqual(['hut', 4, 6, 'up'])
          expect(leadsFrom(room, 4, 7)).toStrictEqual(['blank-scene', 10, 7, 'down'])
          const again = await build(bench, { door: ['blank-scene', 3, 6], room: 'Hut' })
          expect(again.text).toContain('there is a map "Hut" already')
        },
        PATIENT,
      )
    })

    await describe('build: doors that are there, and the way back', async () => {
      await it(
        'opens the outer wall of a room for the way back, and says that one does not see it',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const room = { ...MILL, ground: 'Wooden floor' }
          const wall = { paint: 'Mill', shapes: { 'Top of a wall': 'line row 7 column 0 to row 7 column 9' } }
          const text = await built(bench, room, wall, { door: ['village', 30, 20], to: ['Mill', 5, 6] })
          expect(text).toContain('The wall at mill 5,7 is open now and still looks like a wall')
          expect(leadsFrom(mapIn(folder, 'mill'), 5, 7)?.[0]).toBe('village')
          // Whoever paints over it says it again.
          await built(bench, { paint: 'Mill', shapes: { nothing: 'line row 7 column 0 to row 7 column 9' } })
          await built(bench, wall)
          const again = await built(bench, { door: ['Mill', 5, 7], to: ['village', 30, 21] })
          expect(again).toContain('The wall at mill 5,7 is open now')
          expect(again).not.toContain('Painted on mill')
          const { text: went } = await callTool(bench, 'play', { map: 'mill', do: ['walk 5,7'] })
          expect(went).toContain('now on village 30,21')
        },
        PATIENT,
      )

      await it(
        'leads a door there is elsewhere, makes no second way back and says which door is left behind',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const text = await built(bench, { door: ['village', 14, 9], to: ['bakery', 5, 6] })
          expect(text).toContain('"Way out" at bakery 5,7 leads back to village already')
          expect(text).toContain('"Way out" at inn 5,7 still leads to village')
          expect(leadsFrom(mapIn(folder, 'village'), 14, 9)?.[0]).toBe('bakery')
          const gone = await built(bench, { remove: 'Bakery door', at: ['village', 23, 9] })
          expect(gone).toContain('Bakery door')
        },
        PATIENT,
      )

      await it(
        'knows the door beside where one comes out for the way back, also one of the same call',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const [there, back] = [
            { door: ['village', 30, 20], to: ['Mill', 5, 6] },
            { door: ['Mill', 5, 7], to: ['village', 30, 21], back: true },
          ]
          const leadsTo = ({ inline }: ObjectPlacement, to: string) =>
            inline?.components.some(({ type, targetMapId }) => type === 'teleport' && targetMapId === to)
          const doorsOn = (id: string, to: string) =>
            mapIn(folder, id).objectPlacements?.filter((one) => leadsTo(one, to)).length
          expect(await built(bench, MILL, there, back)).toContain('village 30,20 leads back to mill already.')
          expect([doorsOn('village', 'mill'), doorsOn('mill', 'village')]).toStrictEqual([1, 1])
          // From another place it is one more, once somebody says so.
          const second = { door: ['village', 6, 9], to: ['Mill', 2, 2] }
          expect(await built(bench, second)).toContain('already; "back": true makes one here as well.')
          await built(bench, { ...second, back: true })
          expect([doorsOn('village', 'mill'), doorsOn('mill', 'village')]).toStrictEqual([2, 2])
        },
        PATIENT,
      )

      await it(
        'names all that is wrong with a map or a door, and changes nothing',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const seen = new FolderDigest().of(folder)
          const told = async (...changes: object[]) => {
            const { text, isRefused } = await build(bench, ...changes)
            expect(isRefused ? '' : text).toBe('')
            return text
          }
          const map = await told({ map: 'Mill', size: 'large' }, { ...DOOR, to: ['Mill', 5, 6] })
          expect(map).not.toContain('there is no map')
          expect(map).toContain('changes[0].size: expected columns x rows')
          expect(map).toContain('garden:Grass')
          expect(await told({ map: 'Village square', ground: 'garden:Grass' })).toContain(
            'there is a map "Village square"',
          )
          expect(await told({ door: ['village', 30, 20] })).toContain('expected "to"')
          expect(await told({ door: ['village', 30, 20], to: ['garden', 7, 6] })).toContain('7,6 on garden is a wall')
          expect(await told({ door: ['village', 30, 20], room: true })).toContain('"map": "a name"')
          expect(await told({ door: ['village', 30, 20], to: ['garden', 20, 12, 'north'] })).toContain('expected up')
          expect(new FolderDigest().of(folder)).toBe(seen)
        },
        PATIENT,
      )
    })
  })
}
