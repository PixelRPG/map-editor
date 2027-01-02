/** What a guest of a run takes from whoever leads it: what may change in a run, if it is whole, and nothing else. */

import { describe, expect, it } from '@gjsify/unit'
import * as commands from '../commands/index.ts'
import { BUILT_IN_COMMANDS } from '../commands/registry.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { PaintTileCommand, TileCommand } from '../commands/paint-tile.command.ts'
import { TakeOverMapCommand } from '../commands/take-over-map.command.ts'
import { MapResource } from '../resource/MapResource.ts'
import { copyMap, restOfMap } from '../sync/map-copy.ts'
import { heardEdit } from '../sync/session-controller.ts'
import type { LayerData, MapData } from '../types/data/index.ts'
import { ledEditIn } from './led-edit.ts'
import { WHOLE_MAP } from './messages.ts'

const sent = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T
const stroke = new PaintTileCommand({ layerId: 'ground', tileX: 1, tileY: 2, spriteId: 3, previousSprites: [] })
const thing = new PlaceObjectCommand({
  placement: { id: 'sign', layerId: 'ground', tileX: 1, tileY: 1, defId: 'sign' },
})
const roofs: LayerData = {
  id: 'roofs',
  name: 'Roofs',
  visible: true,
  plane: 'overlay',
  sprites: [{ x: 7, y: -3, spriteSetId: 'terrain', spriteId: 1 }],
}
const onRoofs = { ...thing.payload.placement, layerId: 'roofs' }
const spot = { below: 'ground', above: null, plane: undefined }
const move = { layerId: 'roofs', index: 0, previousIndex: 1, from: spot, to: spot }
const visible = { layerId: 'roofs', visible: false, previousVisible: true }
const area = { zoneId: 'wood', before: null, after: { name: 'Wood', mood: 'night' as const } }
const gone = { tiles: [], things: [onRoofs], zones: [] }
/** A thing with a component this app does not know. */
const MADE = { ...onRoofs, defId: undefined, inline: { id: 'a', name: 'A', components: [{ type: 'no.such' }] } }
const floor = { layerId: 'ground', spriteSetId: 'terrain', spriteId: 1 }
const cell = { tileX: 1, tileY: 2, previousSprites: [{ spriteSetId: 'terrain', spriteId: 0 }] }
const NO_CELLS = [
  { tileX: 0.5 },
  { tileY: '2' },
  { previousSprites: undefined },
  { previousSprites: [{ spriteId: 0 }] },
]
/** One of each kind but the things, which have a test of their own, and what is no edit of that kind. */
const WHOLE_AND_BROKEN: readonly (readonly [{ kind: string; payload: unknown }, readonly object[]])[] = [
  [
    new commands.PaintTileCommand({ layerId: 'ground', spriteId: 3, ...cell }),
    [{ layerId: null }, { spriteId: '3' }, ...NO_CELLS],
  ],
  [new commands.EraseTileCommand({ layerId: 'ground', ...cell }), [{ layerId: null }, ...NO_CELLS]],
  [
    new commands.FillTileCommand({ layerId: 'ground', spriteId: 3, cells: [cell] }),
    [{ spriteId: null }, { cells: null }, ...NO_CELLS.map((change) => ({ cells: [{ ...cell, ...change }] }))],
  ],
  [
    new commands.PaintCellsCommand({ layerId: 'ground', cells: [{ ...cell, sprites: [] }] }),
    [{ cells: [cell] }, { cells: [{ ...cell, sprites: [], layerId: 3 }] }],
  ],
  [
    new commands.AddLayerCommand({ layer: roofs, index: 1 }),
    [
      { layer: null },
      { layer: { ...roofs, id: '' } },
      { layer: { ...roofs, id: 3 } },
      { layer: { ...roofs, name: 3 } },
      { layer: { ...roofs, name: null } },
      { layer: { ...roofs, plane: 'sky' } },
      { layer: { ...roofs, plane: 'sky', sprites: 'all' } },
      { layer: { ...roofs, sprites: [{ x: 'left', y: 0, spriteSetId: 'terrain', spriteId: 1 }] } },
      { layer: { ...roofs, sprites: 'all' } },
      { index: 0.5 },
      { ifLike: 3 },
    ],
  ],
  [
    new commands.DuplicateLayerCommand({ layer: roofs, index: 1, placements: [onRoofs] }),
    [
      { placements: undefined },
      { placements: [thing.payload.placement] },
      { placements: [null] },
      { index: undefined },
    ],
  ],
  [
    new commands.RemoveLayerCommand({ layer: roofs, index: 1, placements: [onRoofs] }),
    [{ layer: 'roofs' }, { placements: [{ ...onRoofs, tileX: 'left' }] }, { placements: [MADE] }],
  ],
  [
    new commands.RenameLayerCommand({ layerId: 'roofs', name: 'Top', previousName: 'Roofs' }),
    [{ name: 3 }, { layerId: null }, { previousName: 3 }],
  ],
  [
    new commands.ReorderLayerCommand(move),
    [{ index: '0' }, { previousIndex: null }, { from: { below: 1, above: null } }],
  ],
  [
    new commands.SetLayerPlaneCommand({ ...move, plane: 'hero', previousPlane: 'overlay' }),
    [{ plane: 'sky' }, { plane: undefined }, { previousPlane: 3 }, { ifAt: { ...spot, plane: 'sky' } }, { to: null }],
  ],
  [
    new commands.SetLayerVisibilityCommand(visible),
    [{ visible: 'no' }, { layerId: 3 }, { previousVisible: undefined }],
  ],
  [
    new commands.SetLayerLockedCommand({ layerId: 'roofs', locked: true, previousLocked: false }),
    [{ locked: 1 }, { previousLocked: undefined }],
  ],
  [
    new commands.PaintZoneCommand({ zoneId: 'wood', cells: [[0, 1, 2]], previous: [] }),
    [{ cells: [[0, 2, 1]] }, { previous: null }, { previous: [null] }],
  ],
  [new commands.EditZoneCommand(area), [{ zoneId: '' }, { after: { name: '' } }, { after: null }]],
  [
    new commands.ResizeMapCommand({ before: { columns: 9, rows: 9 }, after: { columns: 4, rows: 9 }, gone }),
    [
      { after: { columns: 0, rows: 9 } },
      { before: null },
      { gone: { ...gone, things: [{ ...onRoofs, tileX: 'left' }] } },
      { gone: { ...gone, things: [MADE] } },
      { gone: { ...gone, tiles: 'all' } },
    ],
  ],
  [
    new commands.SetMapFloorCommand({ before: null, after: floor }),
    [{ after: undefined }, { before: { ...floor, spriteId: 'grass' } }, { after: { layerId: 'ground' } }],
  ],
]
const room = MapResource.ofData({
  id: 'room',
  name: 'Room',
  version: '1.0.0',
  ...{ columns: 2, rows: 2, tileWidth: 16, tileHeight: 16, spriteSets: [] },
  layers: [
    { id: 'ground', name: 'Ground', visible: true, sprites: [{ x: 0, y: 0, spriteSetId: 'terrain', spriteId: 1 }] },
  ],
} as MapData)

export default async () => {
  await describe('an edit of whoever leads a run', async () => {
    await it('is done when it is one of the ground, in each direction', async () => {
      for (const direction of ['apply', 'revert', 'redo'] as const) {
        const edit = ledEditIn(sent({ ...heardEdit(stroke, direction), direction }))
        expect([edit?.command instanceof TileCommand, edit?.direction, edit?.isFriends]).toStrictEqual([
          true,
          direction,
          undefined,
        ])
      }
    })

    await it('is done when it is one of a thing, placed or removed', async () => {
      for (const command of [thing, new RemoveObjectCommand(thing.payload)]) {
        const edit = ledEditIn(sent({ ...heardEdit(command, 'apply'), direction: 'apply' as const }))
        expect([edit?.command.kind, edit?.direction, edit?.isFriends]).toStrictEqual([command.kind, 'apply', undefined])
      }
    })

    await it('is not done when the thing it names cannot be built', async () => {
      const { placement } = thing.payload
      const word = (payload: unknown) => ({ kind: PlaceObjectCommand.KIND, payload, direction: 'apply' as const })
      const made = { id: 'made', name: 'Made', components: [{ type: 'no.such', data: {} }] }
      const broken = [
        null,
        {},
        { placement: { ...placement, tileX: 'left' } },
        { placement: { ...placement, defId: undefined, inline: made } },
        { placement, replaced: { id: 'sign' } },
        { placement, ifLike: 3 },
      ]
      for (const payload of broken) expect(ledEditIn(word(payload))).toBe(null)
      expect(ledEditIn({ ...word({ placement: { id: 'sign' } }), kind: RemoveObjectCommand.KIND })).toBe(null)
      expect(ledEditIn(word({ placement, replaced: placement, ifLike: 'x' }))?.command.kind).toBe('object.place')
    })

    await it('is done whatever it changes of a map, and not when a part of it is broken', async () => {
      const tried = WHOLE_AND_BROKEN.map(([{ kind }]) => kind)
      expect([...tried, 'object.place', 'object.remove'].sort()).toStrictEqual(Object.keys(BUILT_IN_COMMANDS).sort())
      for (const [{ kind, payload }, broken] of WHOLE_AND_BROKEN) {
        const word = (change: object) => ({ kind, payload: sent({ ...(payload as object), ...change }) })
        expect([kind, ledEditIn({ ...word({}), direction: 'apply' })?.command.kind]).toStrictEqual([kind, kind])
        for (const change of broken) {
          expect([kind, change, ledEditIn({ ...word(change), direction: 'revert' })]).toStrictEqual([
            kind,
            change,
            null,
          ])
        }
      }
    })

    await it('is done with every layer a file can have, whatever its id, and without a name', async () => {
      const { name: _, ...nameless } = roofs
      const layers = [...['Ground 1', 'Layer_A', 'Dächer', 'x'.repeat(80)].map((id) => ({ ...roofs, id })), nameless]
      for (const layer of layers) {
        const placements = [{ ...onRoofs, layerId: layer.id }]
        for (const kind of [commands.RemoveLayerCommand.KIND, commands.DuplicateLayerCommand.KIND]) {
          const edit = ledEditIn({ kind, payload: sent({ layer, index: 1, placements }), direction: 'apply' })
          expect([layer.id, edit?.command.kind]).toStrictEqual([layer.id, kind])
        }
      }
      const payload = { layerId: 'roofs', name: 'Top' }
      expect(ledEditIn({ kind: commands.RenameLayerCommand.KIND, payload, direction: 'apply' })).not.toBe(null)
    })

    await it('is not done when it says nothing, whatever it is', async () => {
      for (const kind of Object.keys(BUILT_IN_COMMANDS))
        for (const payload of [null, {}, 'all', []])
          expect([kind, payload, ledEditIn({ kind, payload, direction: 'apply' })]).toStrictEqual([kind, payload, null])
    })

    await it('is not done when it is of anything else, which no leader of this version says', async () => {
      expect(ledEditIn({ kind: 'no.such', payload: {}, direction: 'apply' })).toBe(null)
    })

    await it('is the whole map when that is said, and nothing when it is no map', async () => {
      const whole = ledEditIn({ kind: WHOLE_MAP, payload: sent(copyMap(room.mapData)), direction: 'apply' })
      expect([whole?.command instanceof TakeOverMapCommand, whole?.direction]).toStrictEqual([true, 'apply'])
      for (const payload of [null, {}, { columns: -1, rows: 2, layers: [], tiles: [] }])
        expect(ledEditIn({ kind: WHOLE_MAP, payload, direction: 'apply' })).toBe(null)
    })

    await it('takes the rest of a map only as its file could have it', async () => {
      const said = (rest: unknown) =>
        ledEditIn({ kind: WHOLE_MAP, payload: sent({ ...copyMap(room.mapData), rest }), direction: 'apply' })
      const rest = restOfMap(room.mapData)
      const sheet = { id: 'sea', type: 'spriteset', firstGid: 1, path: '../spritesets/sea.json' }
      expect(said({ ...rest, spriteSets: [sheet], mood: 'night' })?.command.kind).toBe(WHOLE_MAP)
      // The maps of a game can lie in folders of their own.
      const deep = { ...sheet, path: '../../../spritesets/sea.json' }
      expect(said({ ...rest, spriteSets: [deep] })?.command.kind).toBe(WHOLE_MAP)
      const broken: object[] = [
        { spriteSets: 'all' },
        { spriteSets: [null] },
        { spriteSets: [{ ...sheet, path: 7 }] },
        { spriteSets: [{ ...sheet, id: '' }] },
        { music: 'rain' },
        { music: { soundId: 'rain', volume: 9 } },
        { floor: { layerId: 'ground' } },
        { tileWidth: 0 },
        { tileHeight: '16' },
        { version: 7 },
      ]
      const taken = broken.filter((change) => said({ ...rest, ...change }) !== null)
      expect(taken).toStrictEqual([])
      for (const no of ['all', 7, []]) expect([no, said(no)?.command.kind ?? null]).toStrictEqual([no, null])
    })
  })
}
