/** What a guest of a run takes from whoever leads it: the ground, a thing and a whole map, and nothing else. */

import { describe, expect, it } from '@gjsify/unit'
import { RenameLayerCommand } from '../commands/layer-lifecycle.command.ts'
import { PlaceObjectCommand, RemoveObjectCommand } from '../commands/object-placement.command.ts'
import { PaintTileCommand, TileCommand } from '../commands/paint-tile.command.ts'
import { TakeOverMapCommand } from '../commands/take-over-map.command.ts'
import { MapResource } from '../resource/MapResource.ts'
import { copyMap } from '../sync/map-copy.ts'
import { heardEdit } from '../sync/session-controller.ts'
import type { MapData } from '../types/data/index.ts'
import { ledEditIn } from './led-edit.ts'
import { WHOLE_MAP } from './messages.ts'

const sent = <T>(value: T) => JSON.parse(JSON.stringify(value)) as T
const stroke = new PaintTileCommand({ layerId: 'ground', tileX: 1, tileY: 2, spriteId: 3, previousSprites: [] })
const thing = new PlaceObjectCommand({
  placement: { id: 'sign', layerId: 'ground', tileX: 1, tileY: 1, defId: 'sign' },
})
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

    await it('is not done when it is of anything else, which no leader of this version says', async () => {
      const layer = new RenameLayerCommand({ layerId: 'ground', name: 'Floor', previousName: 'Ground' })
      expect(ledEditIn(sent({ ...heardEdit(layer, 'apply'), direction: 'apply' as const }))).toBe(null)
      expect(ledEditIn({ kind: 'no.such', payload: {}, direction: 'apply' })).toBe(null)
    })

    await it('is the whole map when that is said, and nothing when it is no map', async () => {
      const whole = ledEditIn({ kind: WHOLE_MAP, payload: sent(copyMap(room.mapData)), direction: 'apply' })
      expect([whole?.command instanceof TakeOverMapCommand, whole?.direction]).toStrictEqual([true, 'apply'])
      for (const payload of [null, {}, { columns: -1, rows: 2, layers: [], tiles: [] }])
        expect(ledEditIn({ kind: WHOLE_MAP, payload, direction: 'apply' })).toBe(null)
    })
  })
}
