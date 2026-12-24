/**
 * The two zone commands on a map's data: what they do, that an undo gives the
 * same JSON back, what an undo leaves alone when a peer worked in between, and
 * what a payload that does not fit the map can not do.
 */

import { describe, expect, it } from '@gjsify/unit'

import { MapFormat } from '../format/MapFormat.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { zoneCellsWithin } from '../services/zone-cells.ts'
import type { MapData, ZoneData, ZoneRun } from '../types/data/index.ts'
import { EditZoneCommand, type EditZonePayload, PaintZoneCommand, type PaintZonePayload } from './zone.command.ts'

const POND: ZoneData = { id: 'pond', name: 'Pond', music: { soundId: 'water', volume: 0.5 }, cells: [[1, 0, 3]] }
const WOOD: ZoneData = {
  id: 'wood',
  name: 'Wood',
  cells: [
    [1, 4, 7],
    [2, 0, 7],
  ],
}
const HILL: ZoneData = { id: 'hill', name: 'Hill', cells: [[3, 0, 1]] }

function open(zones: ZoneData[] = [POND, WOOD, HILL]) {
  const map = {
    id: 'field',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 8,
    rows: 4,
    layers: [{ id: 'l1', name: 'Layer 1', visible: true }],
    ...(zones.length > 0 ? { zones: structuredClone(zones) } : {}),
  } as MapData
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, { mapResource: { mapData: map } })
  return {
    map,
    scene,
    text: () => MapFormat.serialize(map),
    cells: (id: string) => map.zones?.find((zone) => zone.id === id)?.cells,
    paint: (zoneId: string | null, cells: ZoneRun[]) => {
      const command = new PaintZoneCommand({ zoneId, cells, previous: zoneCellsWithin(map, cells) })
      command.apply(scene)
      return command
    },
    edit: (payload: EditZonePayload) => {
      const command = new EditZoneCommand(payload)
      command.apply(scene)
      return command
    },
    remove: (id: string) => {
      const index = map.zones?.findIndex((zone) => zone.id === id) ?? -1
      const { name, music, cells } = map.zones?.[index] as ZoneData
      const command = new EditZoneCommand({
        zoneId: id,
        before: { name, music },
        after: null,
        removed: { index, cells },
      })
      command.apply(scene)
      return command
    },
  }
}

/** Runs `act` and returns how often it warned. */
function warnings(act: () => void): number {
  const original = console.warn
  let count = 0
  console.warn = () => void count++
  try {
    act()
  } finally {
    console.warn = original
  }
  return count
}

export default async () => {
  await describe('PaintZoneCommand', async () => {
    await it('takes the cells from every zone that had them, and gives them back', async () => {
      const at = open()
      const before = at.text()
      // Over two other zones, cells of its own and cells of nobody.
      const stroke = at.paint('hill', [
        [0, 2, 2],
        [1, 2, 5],
        [2, 3, 3],
        [3, 1, 4],
      ])
      expect(at.cells('pond')).toStrictEqual([[1, 0, 1]])
      expect(at.cells('wood')).toStrictEqual([
        [1, 6, 7],
        [2, 0, 2],
        [2, 4, 7],
      ])
      expect(at.cells('hill')).toStrictEqual([
        [0, 2, 2],
        [1, 2, 5],
        [2, 3, 3],
        [3, 0, 4],
      ])
      stroke.revert(at.scene)
      expect(at.text()).toBe(before)
    })

    await it('erases across zones, and gives the cells back', async () => {
      const at = open()
      const before = at.text()
      const erase = at.paint(null, [[1, 2, 5]])
      expect(at.cells('pond')).toStrictEqual([[1, 0, 1]])
      expect(at.cells('wood')).toStrictEqual([
        [1, 6, 7],
        [2, 0, 7],
      ])
      erase.revert(at.scene)
      expect(at.text()).toBe(before)
    })

    await it('does the same when it arrives twice', async () => {
      const at = open()
      const stroke = at.paint('hill', [[1, 2, 5]])
      const once = at.text()
      stroke.apply(at.scene)
      expect(at.text()).toBe(once)
      stroke.revert(at.scene)
      const undone = at.text()
      stroke.revert(at.scene)
      expect(at.text()).toBe(undone)
    })

    await it('leaves cells alone on undo that a peer has painted or erased since', async () => {
      const at = open()
      const stroke = at.paint('hill', [[1, 0, 7]])
      at.paint('wood', [[1, 0, 1]])
      at.paint(null, [[1, 7, 7]])
      stroke.revert(at.scene)
      expect(at.cells('wood')).toStrictEqual([
        [1, 0, 1],
        [1, 4, 6],
        [2, 0, 7],
      ])
      expect(at.cells('pond')).toStrictEqual([[1, 2, 3]])
      expect(at.cells('hill')).toStrictEqual([[3, 0, 1]])
    })

    await it('leaves a cell alone on undo of an erase that a peer has filled since', async () => {
      const at = open()
      const erase = at.paint(null, [[1, 0, 3]])
      at.paint('hill', [[1, 1, 1]])
      erase.revert(at.scene)
      expect(at.cells('pond')).toStrictEqual([
        [1, 0, 0],
        [1, 2, 3],
      ])
      expect(at.cells('hill')).toStrictEqual([
        [1, 1, 1],
        [3, 0, 1],
      ])
    })

    await it('gives cells back when a peer has deleted the painted zone, and none to a deleted one', async () => {
      const at = open()
      const stroke = at.paint('hill', [[1, 2, 5]])
      const removal = at.remove('hill')
      at.remove('pond')
      stroke.revert(at.scene)
      expect(at.map.zones).toStrictEqual([WOOD])
      // The deleted zone comes back without the cells that have an owner now.
      removal.revert(at.scene)
      expect(at.cells('hill')).toStrictEqual([
        [1, 2, 3],
        [3, 0, 1],
      ])
      MapFormat.validate(at.map)
    })

    await it('warns and does nothing for an unknown zone', async () => {
      const at = open()
      const before = at.text()
      expect(warnings(() => at.paint('gone', [[1, 0, 3]]))).toBe(1)
      expect(at.text()).toBe(before)
      const bare = open([])
      expect(warnings(() => bare.paint('gone', [[1, 0, 3]]))).toBe(1)
      bare.paint(null, [[1, 0, 3]])
      expect('zones' in bare.map).toBe(false)
    })

    await it('refuses a payload that would break the map, done or undone', async () => {
      const huge = Array.from({ length: 100_000 }, (_, row): ZoneRun => [row, 0, 1_000_000_000])
      const payloads: unknown[] = [
        null,
        'x',
        {},
        { zoneId: 'pond', previous: [] },
        { zoneId: 'pond', cells: [[1, 0, 1]] },
        { zoneId: 'pond', cells: huge, previous: [] },
        {
          zoneId: 'pond',
          cells: [
            [0, 5, 6],
            [0, 5, 6],
          ],
          previous: [],
        },
        { zoneId: 'pond', cells: [['0', 5, 6]], previous: [] },
        { zoneId: 'pond', cells: [[1, 0, 1]], previous: [null] },
        { zoneId: 'pond', cells: [[1, 0, 1]], previous: [{ zoneId: 'wood', cells: huge }] },
      ]
      for (const payload of payloads) {
        const at = open()
        const before = at.text()
        const command = new PaintZoneCommand(payload as PaintZonePayload)
        expect(warnings(() => command.apply(at.scene))).toBe(1)
        expect(warnings(() => command.revert(at.scene))).toBe(1)
        expect(at.text()).toBe(before)
      }
    })

    await it('gives a cell to one zone only when a peer claims two had it', async () => {
      const at = open()
      const claim = { zoneId: 'hill', cells: [[3, 0, 1]] as ZoneRun[] }
      const both = [
        { zoneId: 'pond', cells: claim.cells },
        {
          zoneId: 'wood',
          cells: [
            [0, 0, 7],
            [3, 0, 7],
          ] as ZoneRun[],
        },
      ]
      new PaintZoneCommand({ ...claim, previous: both }).revert(at.scene)
      expect(at.cells('pond')).toStrictEqual([
        [1, 0, 3],
        [3, 0, 1],
      ])
      expect(at.cells('wood')).toStrictEqual(WOOD.cells)
    })
  })

  await describe('EditZoneCommand', async () => {
    await it('creates a zone at the end; undoing the first one leaves no key', async () => {
      const at = open([])
      const before = at.text()
      const create = at.edit({ zoneId: 'pond', before: null, after: { name: 'Pond' } })
      expect(at.map.zones).toStrictEqual([{ id: 'pond', name: 'Pond', cells: [] }])
      at.paint('pond', [[0, 0, 0]])
      create.apply(at.scene)
      expect(at.cells('pond')).toStrictEqual([[0, 0, 0]])
      create.revert(at.scene)
      expect(at.text()).toBe(before)
    })

    await it('deletes a zone and brings it back in its place with cells and music', async () => {
      for (const id of ['pond', 'wood', 'hill']) {
        const at = open()
        const before = at.text()
        const removal = at.remove(id)
        expect(at.map.zones?.length).toBe(2)
        removal.revert(at.scene)
        expect(at.text()).toBe(before)
        removal.revert(at.scene)
        expect(at.text()).toBe(before)
      }
    })

    await it('brings a zone back without the cells a peer has given away since', async () => {
      const at = open()
      const removal = at.remove('pond')
      at.paint('hill', [[1, 1, 2]])
      removal.revert(at.scene)
      expect(at.cells('pond')).toStrictEqual([
        [1, 0, 0],
        [1, 3, 3],
      ])
      MapFormat.validate(at.map)
    })

    await it('writes name and music in one order of keys, and undoes them exactly', async () => {
      const at = open()
      const before = at.text()
      const { name, music } = POND
      const edit = at.edit({ zoneId: 'pond', before: { name, music }, after: { name: 'Lake' } })
      expect(JSON.stringify(at.map.zones?.[0])).toBe('{"id":"pond","name":"Lake","cells":[[1,0,3]]}')
      edit.revert(at.scene)
      expect(at.text()).toBe(before)
    })

    await it('writes a mood, undoes it, and leaves one alone that a peer chose since', async () => {
      const at = open()
      const before = at.text()
      const { name, music } = POND
      const edit = at.edit({ zoneId: 'pond', before: { name, music }, after: { name, music, mood: 'night' } })
      expect(JSON.stringify(at.map.zones?.[0])).toBe(
        '{"id":"pond","name":"Pond","music":{"soundId":"water","volume":0.5},"mood":"night","cells":[[1,0,3]]}',
      )
      edit.revert(at.scene)
      expect(at.text()).toBe(before)

      edit.apply(at.scene)
      const rename = at.edit({ zoneId: 'pond', before: { name, music }, after: { name: 'Lake', music } })
      expect(at.map.zones?.[0].mood).toBe('night')
      rename.revert(at.scene)
      at.edit({ zoneId: 'pond', before: { name, music, mood: 'night' }, after: { name, music, mood: 'fog' } })
      edit.revert(at.scene)
      expect(at.map.zones?.[0].mood).toBe('fog')
    })

    await it("keeps a peer's cells, music and later name", async () => {
      const at = open()
      const { name, music } = POND
      const rename = at.edit({ zoneId: 'pond', before: { name, music }, after: { name: 'Lake', music } })
      at.paint('pond', [[0, 0, 0]])
      at.edit({ zoneId: 'pond', before: { name: 'Lake', music }, after: { name: 'Lake', music: { soundId: 'rain' } } })
      rename.revert(at.scene)
      expect(at.map.zones?.[0]).toStrictEqual({
        id: 'pond',
        name: 'Pond',
        music: { soundId: 'rain' },
        cells: [
          [0, 0, 0],
          [1, 0, 3],
        ],
      })
      rename.apply(at.scene)
      at.edit({ zoneId: 'pond', before: { name: 'Lake' }, after: { name: 'Sea' } })
      rename.revert(at.scene)
      expect(at.map.zones?.[0].name).toBe('Sea')
    })

    await it('warns and does nothing for an unknown zone or a payload that does not fit', async () => {
      const info = { name: 'Pond' }
      const payloads: unknown[] = [
        null,
        {},
        { zoneId: 'gone', before: info, after: { name: 'Lake' } },
        { zoneId: 'Not An Id', before: null, after: info },
        { zoneId: 'new', before: null, after: null },
        { zoneId: 'new', before: null, after: { name: 7 } },
        { zoneId: 'new', before: null, after: { name: 'New', music: { soundId: 'a', volume: 9 } } },
        { zoneId: 'pond', before: info, after: null },
        { zoneId: 'pond', before: info, after: null, removed: { index: 0, cells: [[9, 9, 9]] } },
        { zoneId: 'pond', before: info, after: null, removed: { index: 'x', cells: [] } },
      ]
      for (const payload of payloads) {
        const at = open()
        const before = at.text()
        const command = new EditZoneCommand(payload as EditZonePayload)
        expect(warnings(() => command.apply(at.scene))).toBe(1)
        expect(warnings(() => command.revert(at.scene))).toBe(1)
        expect(at.text()).toBe(before)
      }
    })

    await it('leaves its payload as it was', async () => {
      const at = open()
      const removal = at.remove('pond')
      const sent = JSON.stringify(removal.payload)
      removal.revert(at.scene)
      at.paint('pond', [[0, 0, 7]])
      at.paint(null, [[1, 0, 1]])
      expect(JSON.stringify(removal.payload)).toBe(sent)
    })
  })
}
