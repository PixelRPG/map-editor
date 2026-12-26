import { describe, expect, it } from '@gjsify/unit'
import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import { PaintCellsCommand } from '../commands/paint-tile.command.ts'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import { TakeOverMapCommand } from '../commands/take-over-map.command.ts'
import type { Command } from '../commands/types.ts'
import { stillPossible } from '../engine/step-effect.ts'
import { MapResource } from '../resource/MapResource.ts'
import { isFriendsThing } from '../services/friends-work.ts'
import { tileHistoryOf } from '../services/tile-history.ts'
import type { MapData } from '../types/data/index.ts'
import { applyToClosedMap, type OwnEdit } from './apply-operation.ts'
import { copyMap, mapCopyError } from './map-copy.ts'
import { mapDigest } from './map-digest.ts'

const ref = (spriteId: number) => ({ spriteSetId: 'terrain', spriteId })
const sign = { id: 'sign', layerId: 'ground', tileX: 1, tileY: 1, defId: 'sign' }

function room(sides = 6): MapResource {
  const cells = Array.from({ length: sides * sides }, (_, i) => ({ x: i % sides, y: Math.floor(i / sides) }))
  return MapResource.ofData({
    id: 'room',
    name: 'Room',
    version: '1.0.0',
    ...{ columns: sides, rows: sides, tileWidth: 16, tileHeight: 16, spriteSets: [] },
    layers: [
      { id: 'ground', name: 'Ground', visible: true, sprites: cells.map((cell) => ({ ...cell, ...ref(1) })) },
      { id: 'roof', name: 'Roof', visible: true, plane: 'overlay' },
    ],
    objectPlacements: [sign],
    zones: [{ id: 'wood', name: 'Wood', cells: [[0, 0, 2]] }],
  } as MapData)
}

const paint = (tileX: number, spriteId: number, solid?: boolean) =>
  new PaintCellsCommand({
    layerId: 'ground',
    cells: [{ tileX, tileY: 0, sprites: [{ ...ref(spriteId), ...(solid && { solid }) }], previousSprites: [ref(1)] }],
  })
const run = (map: MapResource, command: Command, own: OwnEdit[] = []) =>
  applyToClosedMap(map, { command, direction: 'apply' }, own)
const sent = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T
const takeOver = (map: MapResource, from: MapResource, own: OwnEdit[] = []) =>
  run(map, new TakeOverMapCommand(sent(copyMap(from.mapData))), own)
const topRow = ({ mapData }: MapResource) =>
  (mapData.layers[0].sprites ?? []).filter(({ y }) => y === 0).map(({ spriteId }) => spriteId)
const anything = { hasSheet: () => true, hasEntity: () => true }

export default async () => {
  await describe('a map taken over from the host', async () => {
    await it('is the same in everything an edit can change, and keeps the rest', async () => {
      const [host, guest] = [room(), room()]
      guest.mapData.name = 'My room'
      run(host, paint(2, 5, true))
      run(host, ResizeMapCommand.of(host, { columns: 9, rows: 4, origin: { x: -2, y: 0 } }))
      run(host, new PlaceObjectCommand({ placement: { ...sign, id: 'lamp' } }))
      host.mapData.layers[1].name = 'Sky'
      delete host.mapData.zones
      const own = guest.mapData
      takeOver(guest, host)
      expect(mapDigest(guest.mapData)).toBe(mapDigest(host.mapData))
      expect([guest.mapData === own, own.name, own.zones]).toStrictEqual([true, 'My room', undefined])
    })

    await it('takes the past along, and undoes on both sides alike from then on', async () => {
      const [host, guest] = [room(), room()]
      const [first, second] = [paint(2, 5), paint(2, 6)]
      for (const command of [first, second]) run(host, command)
      takeOver(guest, host)
      for (const map of [host, guest]) applyToClosedMap(map, { command: second, direction: 'revert' })
      expect([topRow(host), topRow(guest)]).toStrictEqual([
        [1, 1, 5, 1, 1, 1],
        [1, 1, 5, 1, 1, 1],
      ])
    })

    await it('puts own edits the host has not seen on top, once', async () => {
      const [host, guest] = [room(), room()]
      const mine = [paint(3, 7), new PlaceObjectCommand({ placement: { ...sign, id: 'mine' } })]
      for (const command of mine) run(guest, command)
      run(host, paint(3, 5))
      takeOver(
        guest,
        host,
        mine.map((command) => ({ command, direction: 'apply', lift: null })),
      )
      expect(topRow(guest)).toStrictEqual([1, 1, 1, 7, 1, 1])
      expect(guest.mapData.objectPlacements?.map(({ id }) => id)).toStrictEqual(['sign', 'mine'])
      applyToClosedMap(guest, { command: mine[0], direction: 'revert' })
      expect(topRow(guest)).toStrictEqual([1, 1, 1, 5, 1, 1])
    })

    await it('leaves no undo for a stroke the host never got', async () => {
      const [host, guest] = [room(), room()]
      const [known, lost] = [paint(1, 5), paint(1, 6)]
      for (const map of [host, guest]) run(map, known)
      run(guest, lost)
      const possible = (command: Command) => stillPossible(command, 'revert', anything, guest.mapData) !== null
      expect([possible(known), possible(lost)]).toStrictEqual([true, true])
      takeOver(guest, host)
      expect([possible(known), possible(lost)]).toStrictEqual([true, false])
      expect(tileHistoryOf(guest.mapData).isLost('never heard of')).toBe(false)
    })

    await it('counts what came out different as the work of a friend', async () => {
      const [host, guest] = [room(), room()]
      host.mapData.objectPlacements = [{ ...sign, tileX: 4 }]
      takeOver(guest, host)
      expect(isFriendsThing(guest.mapData, sign)).toBe(true)
    })

    await it('is small also for a big map', async () => {
      const map = room(128)
      for (let x = 0; x < 10; x++) run(map, paint(x, 2 + (x % 3)))
      const size = JSON.stringify(copyMap(map.mapData)).length
      expect(size < 30_000).toBe(true)
      expect(JSON.stringify(map.mapData).length > 20 * size).toBe(true)
    })

    await it('is refused when it is no map', async () => {
      const copy = () => sent(copyMap(room().mapData)) as unknown as Record<string, unknown>
      expect(mapCopyError(copy())).toBe(null)
      const wrong: unknown[] = [
        undefined,
        {},
        { ...copy(), columns: 1e9 },
        { ...copy(), tiles: [{ layerId: 'ground', stacks: [[ref(1)]], runs: [[0, 0, 0, 1e9]] }] },
        { ...copy(), layers: 'none' },
        { ...copy(), layers: [{ id: 'ground', plane: 'cellar' }] },
        { ...copy(), objectPlacements: [{ id: 'sign' }] },
        { ...copy(), history: { stacks: [] } },
      ]
      expect(wrong.map((value) => typeof mapCopyError(value))).toStrictEqual(wrong.map(() => 'string'))
    })
  })
}
