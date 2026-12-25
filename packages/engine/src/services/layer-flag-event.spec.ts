/**
 * Pure command→`LAYER_FLAG_CHANGED`-payload mapping used by
 * `Engine._emitLayerFlagChanged`.
 *
 * Why this matters: the engine emits this payload after EVERY apply/revert
 * path (local, undo, redo, AND inbound peer ops — which deliberately don't
 * emit `COMMAND_EXECUTED`) so the inspector's eye/padlock follows changes
 * it didn't originate. The `apply`-reports-target vs `revert`-reports-
 * previous distinction is the bit that keeps the Layers page in sync after
 * an undo, so it is pinned here independently of a live engine.
 */

import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter, Scene } from 'excalibur'

import {
  AddLayerCommand,
  type Command,
  DuplicateLayerCommand,
  PlaceObjectCommand,
  RemoveLayerCommand,
  RemoveObjectCommand,
  ResizeMapCommand,
  RenameLayerCommand,
  ReorderLayerCommand,
  SetLayerLockedCommand,
  SetLayerPlaneCommand,
  SetLayerVisibilityCommand,
} from '../commands/index.ts'
import { CommandHistory } from '../engine/command-history.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { executeCommandOnScene } from './command-dispatch.ts'
import { layerFlagChange, layerListChange, placementsChange } from './layer-flag-event.ts'

/** A command that is NOT a layer-flag toggle, for the null path. */
const nonLayerCommand: Command = {
  kind: 'noop',
  label: 'noop',
  payload: {},
  apply() {},
  revert() {},
}

export default async () => {
  await describe('layerFlagChange', async () => {
    await describe('visibility command', async () => {
      await it('reports the target value on apply', async () => {
        const cmd = new SetLayerVisibilityCommand({ layerId: 'ground', visible: false, previousVisible: true })
        expect(layerFlagChange(cmd, 'apply')).toStrictEqual({ layerId: 'ground', flag: 'visible', value: false })
      })

      await it('reports the previous value on revert', async () => {
        const cmd = new SetLayerVisibilityCommand({ layerId: 'ground', visible: false, previousVisible: true })
        expect(layerFlagChange(cmd, 'revert')).toStrictEqual({ layerId: 'ground', flag: 'visible', value: true })
      })

      await it('carries the stable layer id through', async () => {
        const cmd = new SetLayerVisibilityCommand({ layerId: 'overlay-7', visible: true, previousVisible: false })
        expect(layerFlagChange(cmd, 'apply')?.layerId).toBe('overlay-7')
      })
    })

    await describe('locked command', async () => {
      await it('reports the target value on apply', async () => {
        const cmd = new SetLayerLockedCommand({ layerId: 'hero', locked: true, previousLocked: false })
        expect(layerFlagChange(cmd, 'apply')).toStrictEqual({ layerId: 'hero', flag: 'locked', value: true })
      })

      await it('reports the previous value on revert', async () => {
        const cmd = new SetLayerLockedCommand({ layerId: 'hero', locked: true, previousLocked: false })
        expect(layerFlagChange(cmd, 'revert')).toStrictEqual({ layerId: 'hero', flag: 'locked', value: false })
      })
    })

    await describe('non-layer command', async () => {
      await it('returns null on apply', async () => {
        expect(layerFlagChange(nonLayerCommand, 'apply')).toBe(null)
      })

      await it('returns null on revert', async () => {
        expect(layerFlagChange(nonLayerCommand, 'revert')).toBe(null)
      })
    })
  })

  await describe('layerListChange', async () => {
    await it('reports an added layer by its stable id', async () => {
      const cmd = new AddLayerCommand({ layer: { id: 'decor', name: 'Decor', visible: true } })
      expect(layerListChange(cmd)).toStrictEqual({ layerId: 'decor' })
    })

    await it('reports a reorder and a change of plane', async () => {
      expect(layerListChange(new ReorderLayerCommand({ layerId: 'bg', index: 1, previousIndex: 0 }))).toStrictEqual({
        layerId: 'bg',
      })
      const setPlane = new SetLayerPlaneCommand({
        layerId: 'roofs',
        plane: 'overlay',
        previousPlane: 'hero',
        index: 2,
        previousIndex: 2,
      })
      expect(layerListChange(setPlane)).toStrictEqual({ layerId: 'roofs' })
    })

    await it('reports a duplicate and a remove by the payload layer id', async () => {
      const content = {
        layer: { id: 'decor-copy', name: 'Decor copy', visible: true },
        index: 2,
        placements: [],
      }
      expect(layerListChange(new DuplicateLayerCommand(content))).toStrictEqual({ layerId: 'decor-copy' })
      expect(layerListChange(new RemoveLayerCommand(content))).toStrictEqual({ layerId: 'decor-copy' })
    })

    await it('reports a rename — the row shows the name', async () => {
      // Not a position change, but an undone or remote rename would
      // otherwise leave the row reading the old name.
      const cmd = new RenameLayerCommand({ layerId: 'decor', name: 'Treetops', previousName: 'Decor' })
      expect(layerListChange(cmd)).toStrictEqual({ layerId: 'decor' })
    })

    await it('is null for the flag commands and for non-layer commands', async () => {
      // The flags have their own mirror; a flag toggle must not make the
      // Layers page rebuild its rows.
      expect(
        layerListChange(new SetLayerVisibilityCommand({ layerId: 'g', visible: false, previousVisible: true })),
      ).toBe(null)
      expect(layerListChange(new SetLayerLockedCommand({ layerId: 'g', locked: true, previousLocked: false }))).toBe(
        null,
      )
      expect(layerListChange(nonLayerCommand)).toBe(null)
    })
  })

  await describe('placementsChange', async () => {
    await it('reports a placed, changed or removed thing, and nothing else', async () => {
      const placement = { id: 'p1', layerId: 'g', tileX: 1, tileY: 2, defId: 'chest' }
      expect(placementsChange(new PlaceObjectCommand({ placement }))).toStrictEqual({ placementId: 'p1' })
      expect(placementsChange(new RemoveObjectCommand({ placement }))).toStrictEqual({ placementId: 'p1' })
      expect(placementsChange(nonLayerCommand)).toBe(null)
      const size = { before: { columns: 4, rows: 4 }, after: { columns: 1, rows: 4 } }
      const gone = { tiles: [], things: [placement], zones: [] }
      expect(placementsChange(new ResizeMapCommand({ ...size, gone }))).toStrictEqual({ placementId: 'p1' })
      expect(placementsChange(new ResizeMapCommand(size))).toBe(null)
    })

    await it('is announced for a tap on the canvas too, which goes past the engine façade', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const placed: string[] = []
      events.on(EngineEvent.PLACEMENTS_CHANGED, ({ placementId }) => void placed.push(placementId))
      const placement = { id: 'p1', layerId: 'g', tileX: 1, tileY: 2, defId: 'chest' }
      const command = Object.assign(new PlaceObjectCommand({ placement }), { apply() {} })
      executeCommandOnScene(new Scene(), events, command)
      expect(placed).toStrictEqual(['p1'])
    })

    await it('says whether a friend did it', async () => {
      const events = new EventEmitter<EngineEventMap>()
      const said: boolean[] = []
      events.on(EngineEvent.PLACEMENTS_CHANGED, ({ byPeer }) => void said.push(byPeer))
      const placement = { id: 'p1', layerId: 'g', tileX: 1, tileY: 2, defId: 'chest' }
      const command = Object.assign(new PlaceObjectCommand({ placement }), { apply() {}, revert() {} })
      const history = new CommandHistory(() => new Scene() as MapScene, events)
      history.execute(command)
      history.applyRemote({ command, direction: 'apply' })
      history.applyRemote({ command, direction: 'revert' })
      expect(said).toStrictEqual([false, true, true])
    })
  })
}
