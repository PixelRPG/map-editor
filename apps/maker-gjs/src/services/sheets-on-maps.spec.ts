/** What a map's list of sheets goes through without a person. By hand: `project-store.spec.ts`, "sheets on maps". */

import { describe, expect, it } from '@gjsify/unit'
import type { MapData, SpriteSetReference } from '@pixelrpg/engine'

import { SheetsOnMaps, type SheetsOnMapsHost } from './sheets-on-maps.ts'

const ref = (id: string): SpriteSetReference => ({
  id,
  path: `../spritesets/${id}.json`,
  type: 'spriteset',
  firstGid: 1,
})

/** A village with grass and water, a cave with water, and a room that never had a sheet. Only grass is read. */
function setUp() {
  const log: string[] = []
  const map = (id: string, ...sheets: string[]) =>
    ({ id, name: id, layers: [], ...(sheets.length > 0 && { spriteSets: sheets.map(ref) }) }) as unknown as MapData
  const maps = [map('village', 'grass', 'water'), map('cave', 'water'), map('room')]
  const resources = new Map(
    maps.map((mapData) => [
      mapData.id,
      {
        mapData,
        takeSpriteSets: () => void log.push(`${mapData.id} reads`),
        dropSpriteSet: (id: string) => void log.push(`${mapData.id} drops ${id}`),
        tilesOf: () => [],
      },
    ]),
  )
  const resource = { maps: resources, spriteSets: new Map([['grass', {}]]) }
  const shown = { resource: resource as typeof resource | null }
  const host = {
    resource: () => shown.resource,
    maps: () => maps,
    liveEngine: () => null,
    isThere: () => true,
    gidSpan: () => 4,
    save: ({ id }: MapData) => void log.push(`${id} saved`),
    out: () => ({
      sendProjectOp: (make: (stamp: object) => { payload: { mapId: string; spriteSets: SpriteSetReference[] } }) => {
        const { mapId, spriteSets } = make({ peerId: 'us', seq: 1 }).payload
        log.push(`told ${mapId}: ${spriteSets.map(({ id }) => id).join(', ')}`)
      },
    }),
  }
  const events = { emit: (event: string) => void log.push(event) }
  const sheets = new SheetsOnMaps(host as unknown as SheetsOnMapsHost, events as never)
  const listOf = (id: string) => resources.get(id)?.mapData.spriteSets?.map((one) => one.id)
  return { sheets, listOf, shown, heard: () => log.splice(0) }
}

export default async () => {
  await describe('SheetsOnMaps', async () => {
    await it('names a sheet on a map before its picture is read, which a copied piece must not do', () => {
      const { sheets, listOf, heard } = setUp()
      sheets.attach('room', ['water'])
      expect([listOf('room'), heard()]).toStrictEqual([undefined, []])
      sheets.name('room', 'water')
      expect(listOf('room')).toStrictEqual(['water'])
      expect(heard()).toStrictEqual([
        'room reads',
        'room saved',
        'map-sheets-changed',
        'sprite-sets-changed',
        'told room: water',
      ])
      // It is there already: nothing to write, and nothing to tell.
      sheets.name('room', 'water')
      expect(heard()).toStrictEqual([])
    })

    await it('takes the list of a friend and does not send it back', () => {
      const { sheets, listOf, heard } = setUp()
      expect(sheets.set('village', [ref('grass')])).toBe(true)
      expect(listOf('village')).toStrictEqual(['grass'])
      expect(heard()).toStrictEqual([
        'village drops water',
        'village reads',
        'village saved',
        'map-sheets-changed',
        'sprite-sets-changed',
      ])
      expect([sheets.set('gone', [ref('grass')]), heard()]).toStrictEqual([false, []])
    })

    await it('takes a deleted sheet off every map that has it, and says which', () => {
      const { sheets, listOf, heard } = setUp()
      expect(sheets.dropFromAll('water')).toStrictEqual(['village', 'cave'])
      expect(['village', 'cave', 'room'].map(listOf)).toStrictEqual([['grass'], [], undefined])
      // The word that the sheet is gone goes out once, for all maps together.
      expect(heard()).toStrictEqual([
        ...['village drops water', 'village saved', 'map-sheets-changed'],
        ...['cave drops water', 'cave saved', 'map-sheets-changed'],
      ])
      expect(sheets.dropFromAll('water')).toStrictEqual([])
    })

    await it('gives a sheet back to the maps that are still there', () => {
      const { sheets, listOf } = setUp()
      sheets.dropFromAll('water')
      sheets.putBack('water', ['cave', 'deleted-map'])
      expect(['village', 'cave'].map(listOf)).toStrictEqual([['grass'], ['water']])
    })

    await it('tells a friend who deleted a sheet again which maps have it', () => {
      const { sheets, heard } = setUp()
      sheets.tellAgain('water')
      expect(heard()).toStrictEqual(['told village: grass, water', 'told cave: water'])
    })

    await it('knows of no sheets and changes nothing without a game', () => {
      const { sheets, shown, heard } = setUp()
      shown.resource = null
      sheets.attach('village', ['grass'])
      sheets.putBack('grass', ['village'])
      const answers = [sheets.of('village'), sheets.has('village', 'grass'), sheets.put('village', 'grass')]
      expect(answers).toStrictEqual([[], false, null])
      expect([sheets.takeOff('village', 'grass'), sheets.dropFromAll('grass'), heard()]).toStrictEqual([null, [], []])
    })
  })
}
