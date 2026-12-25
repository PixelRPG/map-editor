import { describe, expect, it } from '@gjsify/unit'
import type { MapBounds } from '@pixelrpg/engine'

import {
  doorTargetState,
  type DoorSide,
  isUnseenWay,
  oppositeFacing,
  planDoorBack,
  readDoorTeleport,
  withDoorTarget,
  withDoorTargetComponents,
  wayOutOfDoor,
  withoutDoorTarget,
  fieldsOfGoesTo,
} from './door-target.model.ts'

const BIG: MapBounds = { columns: 100, rows: 100 }

export default async function doorTargetModelSuite(): Promise<void> {
  await describe('readDoorTeleport', async () => {
    await it('finds the teleport component and ignores the rest', async () => {
      const teleport = readDoorTeleport([
        { type: 'trigger', on: 'walk-onto' },
        { type: 'teleport', targetMapId: 'tree-house', targetTileX: 10, targetTileY: 12, facing: 'up' },
      ])
      expect(teleport?.targetMapId).toBe('tree-house')
      expect(teleport?.targetTileX).toBe(10)
      expect(teleport?.facing).toBe('up')
    })

    /** This `null` is what tells the Selected page not to show a "Goes to" row at all. */
    await it('is null for a placement that is not a door', async () => {
      expect(readDoorTeleport([{ type: 'trigger', on: 'walk-onto' }])).toBe(null)
      expect(readDoorTeleport(undefined)).toBe(null)
    })
  })

  await describe('isUnseenWay', async () => {
    const step = { type: 'trigger', on: 'walk-onto' }
    const way = { type: 'teleport', targetMapId: 'cave' }

    await it('is a way one steps onto that has no picture', async () => {
      expect(isUnseenWay([step, way])).toBe(true)
      expect(isUnseenWay([step, way, { type: 'visual', spriteSetId: '', spriteId: 0 }])).toBe(true)
    })

    await it('is not one with a picture, one to press a key at, or no way at all', async () => {
      expect(isUnseenWay([step, way, { type: 'visual', spriteSetId: 'tiles', spriteId: 3 }])).toBe(false)
      expect(isUnseenWay([{ type: 'trigger', on: 'action-button' }, way])).toBe(false)
      expect(isUnseenWay([step])).toBe(false)
      expect(isUnseenWay(undefined)).toBe(false)
    })
  })

  await describe('fieldsOfGoesTo', async () => {
    await it('says the place once: the numbers only in Full view', async () => {
      expect(fieldsOfGoesTo(['trigger', 'teleport'], false)).toStrictEqual([
        'teleport.targetMapId',
        'teleport.targetTileX',
        'teleport.targetTileY',
      ])
      expect(fieldsOfGoesTo(['trigger', 'teleport'], true)).toStrictEqual(['teleport.targetMapId'])
    })

    await it('leaves a teleport whole that was added by hand', async () => {
      expect(fieldsOfGoesTo(['visual'], false)).toStrictEqual([])
    })
  })

  await describe('doorTargetState', async () => {
    const maps = new Map([
      ['tree-house', "Link's Tree House"],
      ['kokiri-forest', 'Kokiri Forest'],
    ])

    await it('resolves a complete target to the map NAME', async () => {
      const state = doorTargetState({ targetMapId: 'tree-house', targetTileX: 10, targetTileY: 12 }, maps)
      expect(state.kind).toBe('set')
      if (state.kind !== 'set') return
      expect(state.mapName).toBe("Link's Tree House")
      expect(state.tile).toStrictEqual({ x: 10, y: 12 })
    })

    await it('is unset for a fresh door and for one with no arrival tile', async () => {
      expect(doorTargetState(null, maps).kind).toBe('unset')
      expect(doorTargetState({}, maps).kind).toBe('unset')
      // Names a map but puts the hero nowhere on it — the same case
      // `collectAtlasTeleports` nulls for the atlas.
      expect(doorTargetState({ targetMapId: 'tree-house' }, maps).kind).toBe('unset')
    })

    /**
     * A target naming a map the project no longer has must read
     * differently from one naming no map: it is a data error the user
     * cannot see from the map itself, and "Nowhere yet" would hide it.
     */
    await it('is broken, not unset, when the named map is gone', async () => {
      const state = doorTargetState({ targetMapId: 'deleted-cave', targetTileX: 1, targetTileY: 1 }, maps)
      expect(state.kind).toBe('broken')
      if (state.kind !== 'broken') return
      expect(state.targetMapId).toBe('deleted-cave')
    })
  })

  await describe('withDoorTarget', async () => {
    await it('writes the pick and keeps what the picker never asked', async () => {
      const next = withDoorTarget(
        { targetMapId: 'old-map', targetTileX: 1, targetTileY: 2, facing: 'left', label: 'Back door' },
        'tree-house',
        { x: 10, y: 12 },
      )
      expect(next.type).toBe('teleport')
      expect(next.targetMapId).toBe('tree-house')
      expect(next.targetTileX).toBe(10)
      expect(next.targetTileY).toBe(12)
      // Hand-authored answers the flow has no UI for survive a re-point.
      expect(next.facing).toBe('left')
      expect(next.label).toBe('Back door')
    })

    await it('builds a complete teleport for a door that had none', async () => {
      const next = withDoorTarget(null, 'tree-house', { x: 3, y: 4 })
      expect(next).toStrictEqual({ type: 'teleport', targetMapId: 'tree-house', targetTileX: 3, targetTileY: 4 })
    })
  })

  await describe('withoutDoorTarget', async () => {
    await it('drops the destination and keeps the hand-authored rest', async () => {
      const next = withoutDoorTarget({
        targetMapId: 'tree-house',
        targetTileX: 10,
        targetTileY: 12,
        facing: 'up',
        label: 'Front door',
      })
      expect(next).toStrictEqual({ type: 'teleport', facing: 'up', label: 'Front door' })
    })

    await it('leaves no undefined keys behind for a bare teleport', async () => {
      // `toStrictEqual` would pass on `{ facing: undefined }`, so assert
      // the key set: an explicit `undefined` would be serialised into
      // the saved project as `null`.
      const next = withoutDoorTarget({ targetMapId: 'tree-house', targetTileX: 1, targetTileY: 2 })
      expect(Object.keys(next).sort()).toStrictEqual(['type'])
    })

    await it('yields a bare teleport for a door that carried none', async () => {
      expect(withoutDoorTarget(null)).toStrictEqual({ type: 'teleport' })
    })

    await it('reads back as unset', async () => {
      const cleared = withoutDoorTarget({ targetMapId: 'tree-house', targetTileX: 1, targetTileY: 2 })
      expect(doorTargetState(cleared, new Map([['tree-house', 'Tree House']])).kind).toBe('unset')
    })
  })

  await describe('withDoorTargetComponents', async () => {
    const teleport = { type: 'teleport' as const, targetMapId: 'tree-house', targetTileX: 1, targetTileY: 2 }

    await it('replaces the teleport in place and keeps the rest', async () => {
      const next = withDoorTargetComponents(
        [
          { type: 'sprite', spriteSetId: 'overworld' },
          { type: 'teleport', targetMapId: 'kokiri-forest' },
          { type: 'trigger', on: 'walk-onto' },
        ],
        teleport,
      )
      expect(next.map((component) => component.type)).toStrictEqual(['sprite', 'teleport', 'trigger'])
      expect(next[1]).toStrictEqual(teleport)
      // What makes the door back look like a door: its sprite survives.
      expect(next[0]).toStrictEqual({ type: 'sprite', spriteSetId: 'overworld' })
    })

    await it('appends to a definition that carried no teleport', async () => {
      expect(withDoorTargetComponents([{ type: 'sprite' }], teleport)).toStrictEqual([{ type: 'sprite' }, teleport])
      expect(withDoorTargetComponents(undefined, teleport)).toStrictEqual([teleport])
    })
  })

  await describe('planDoorBack', async () => {
    await it('is the inverse of the facing', async () => {
      expect(oppositeFacing('up')).toBe('down')
      expect(oppositeFacing('down')).toBe('up')
      expect(oppositeFacing('left')).toBe('right')
      expect(oppositeFacing('right')).toBe('left')
    })

    const side = (x: number, y: number, blocked: string[] = [], bounds = BIG): DoorSide => ({
      tile: { x, y },
      bounds,
      fits: (tile) => !blocked.includes(`${tile.x},${tile.y}`),
    })

    /**
     * The sample project's own Kokiri Forest ↔ tree house pair, which is
     * the geometry this function has to reproduce: door at (76, 67)
     * arriving facing `up` at (10, 12), return door at (10, 13) pointing
     * back at (76, 68).
     */
    await it('reproduces the sample project authoring', async () => {
      const plan = planDoorBack({ source: side(76, 67), arrival: side(10, 12), facing: 'up' })
      expect(plan).toStrictEqual({ placeAt: { x: 10, y: 13 }, targetTile: { x: 76, y: 68 }, facing: 'down' })
    })

    await it('lets the hero out below a door that names no side, looking away from it', async () => {
      const plan = planDoorBack({ source: side(14, 11), arrival: side(9, 9) })
      expect(plan).toStrictEqual({ placeAt: { x: 9, y: 10 }, targetTile: { x: 14, y: 12 }, facing: 'down' })
    })

    /**
     * A return door on the arrival tile is a trigger the hero
     * materialises standing on, and the pair would bounce them forever.
     */
    await it('never puts the return door on the arrival tile', async () => {
      for (const facing of ['up', 'down', 'left', 'right'] as const) {
        const plan = planDoorBack({ source: side(5, 5), arrival: side(9, 9), facing })
        expect(plan?.placeAt).not.toStrictEqual({ x: 9, y: 9 })
        expect(plan?.targetTile).not.toStrictEqual({ x: 5, y: 5 })
      }
    })

    await it('comes out beside the door before behind it, and looks away from it there too', async () => {
      expect(wayOutOfDoor(side(5, 5, ['5,6']))).toStrictEqual({ tile: { x: 4, y: 5 }, facing: 'left' })
      expect(wayOutOfDoor(side(5, 5, ['5,6', '4,5', '6,5']))).toStrictEqual({ tile: { x: 5, y: 4 }, facing: 'up' })
      expect(wayOutOfDoor(side(5, 5, ['6,5']), 'left')).toStrictEqual({ tile: { x: 5, y: 6 }, facing: 'down' })
    })

    await it('takes the other side at the edge of the map', async () => {
      const small = { columns: 4, rows: 4 }
      const plan = planDoorBack({ source: side(0, 3, [], small), arrival: side(2, 3, [], small) })
      expect(plan).toStrictEqual({ placeAt: { x: 2, y: 2 }, targetTile: { x: 0, y: 2 }, facing: 'up' })
    })

    await it('is nothing where nobody can stand', async () => {
      const shut = ['5,4', '5,6', '4,5', '6,5']
      expect(planDoorBack({ source: side(5, 5, shut), arrival: side(9, 9) })).toBe(null)
      expect(planDoorBack({ source: side(9, 9), arrival: side(5, 5, shut) })).toBe(null)
      expect(planDoorBack({ source: side(0, 0, [], { columns: 1, rows: 1 }), arrival: side(9, 9) })).toBe(null)
    })
  })
}
