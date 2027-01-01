import { describe, expect, it } from '@gjsify/unit'

import { type Command, type EditZonePayload, PaintZoneCommand } from '../commands/index.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { zoneCellsWithin } from '../services/zone-cells.ts'
import type { MapData, ZoneRun } from '../types/data/index.ts'
import { isStableId } from '../types/data/stable-id.ts'
import { ZoneOperations } from './zone-operations.ts'

function open(map: unknown = { zones: [] }) {
  const sent: Command<EditZonePayload>[] = []
  const operations = new ZoneOperations(
    () => (map ? ({ mapResource: { mapData: map } } as never) : null),
    (command) => sent.push(command as Command<EditZonePayload>) > 0,
  )
  return { operations, sent }
}

/** A map with one painted zone with music, and operations that run their commands on it. */
function painted() {
  const map = {
    columns: 8,
    rows: 4,
    zones: [{ id: 'pond', name: 'Pond', music: { soundId: 'water', volume: 0.5 }, cells: [[1, 0, 3]] }],
  } as unknown as MapData
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, { mapResource: { mapData: map } })
  const sent: Command[] = []
  const operations = new ZoneOperations(
    () => scene,
    (command) => {
      sent.push(command)
      command.apply(scene)
      return true
    },
  )
  const paint = (cells: ZoneRun[]) => {
    new PaintZoneCommand({ zoneId: 'pond', cells, previous: zoneCellsWithin(map, cells) }).apply(scene)
  }
  return { map, operations, sent, paint, undo: () => sent.at(-1)?.revert(scene) }
}

export default async () => {
  await describe('changing and deleting a zone', async () => {
    await it('takes the music key away for the music of the map', async () => {
      const { map, operations, undo } = painted()
      expect(operations.edit('pond', { music: null })).toBe(true)
      expect('music' in (map.zones?.[0] ?? {})).toBe(false)
      undo()
      expect(map.zones?.[0].music).toStrictEqual({ soundId: 'water', volume: 0.5 })
    })

    await it('renames and leaves the tiles a peer painted meanwhile', async () => {
      const { map, operations, paint, undo } = painted()
      paint([[2, 0, 3]])
      operations.edit('pond', { name: '  Lake ' })
      expect(map.zones?.[0].name).toBe('Lake')
      expect(map.zones?.[0].cells).toStrictEqual([
        [1, 0, 3],
        [2, 0, 3],
      ])
      paint([[3, 0, 1]])
      undo()
      expect(map.zones?.[0].name).toBe('Pond')
      expect(map.zones?.[0].cells.length).toBe(3)
    })

    await it('keeps what a newer app wrote into a zone, also over a delete and its undo', async () => {
      const { map, operations, paint, undo } = painted()
      const newer = { weather: { rain: 2 } }
      Object.assign(map.zones?.[0] ?? {}, newer, { music: { soundId: 'water', loop: 'twice' } })
      const kept = () => ({ ...(map.zones?.[0] as unknown as Record<string, unknown>) })
      operations.edit('pond', { name: 'Lake' })
      paint([[2, 0, 1]])
      expect(kept().weather).toStrictEqual(newer.weather)
      expect(kept().music).toStrictEqual({ soundId: 'water', loop: 'twice' })
      const before = JSON.stringify(map.zones)
      operations.remove('pond')
      undo()
      expect(JSON.stringify(map.zones)).toBe(before)
    })

    await it('gives a zone a mood and takes it away, and a rename leaves it', async () => {
      const { map, operations, sent, undo } = painted()
      expect(operations.edit('pond', { mood: 'fog' })).toBe(true)
      expect(operations.edit('pond', { mood: 'fog' })).toBe(false)
      operations.edit('pond', { name: 'Lake' })
      expect(map.zones?.[0].mood).toBe('fog')
      expect(operations.remove('pond')).toBe(true)
      undo()
      expect(map.zones?.[0].mood).toBe('fog')
      operations.edit('pond', { mood: null })
      expect('mood' in (map.zones?.[0] ?? {})).toBe(false)
      expect(sent.length).toBe(4)
    })

    await it('brings tiles and music back when a delete is undone', async () => {
      const { map, operations, undo } = painted()
      const before = JSON.stringify(map.zones)
      expect(operations.remove('pond')).toBe(true)
      expect(map.zones).toBeUndefined()
      undo()
      expect(JSON.stringify(map.zones)).toBe(before)
    })

    await it('sends nothing for no change, an empty name or a zone that is gone', async () => {
      const { operations, sent } = painted()
      expect(operations.edit('pond', { name: 'Pond' })).toBe(false)
      expect(operations.edit('pond', { name: '  ' })).toBe(false)
      expect(operations.edit('hill', { name: 'Hill' })).toBe(false)
      expect(operations.remove('hill')).toBe(false)
      expect(sent.length).toBe(0)
    })
  })

  await describe('making a zone', async () => {
    await it('sends one command that creates it under the typed name', async () => {
      const { operations, sent } = open()
      const id = operations.add('  Forest ')
      expect(isStableId(id)).toBe(true)
      expect(sent.map((command) => command.kind)).toStrictEqual(['zone.edit'])
      expect(sent[0].payload).toStrictEqual({ zoneId: id, before: null, after: { name: 'Forest' } })
    })

    await it('gives two zones of one name ids of their own', async () => {
      const { operations } = open()
      const first = operations.add('Forest')
      const second = operations.add('Forest')
      expect(first === second).toBe(false)
    })

    await it('does nothing for an empty name or without a map', async () => {
      const named = open()
      expect(named.operations.add('   ')).toBeNull()
      expect(named.sent.length).toBe(0)
      expect(open(null).operations.add('Forest')).toBeNull()
    })
  })
}
