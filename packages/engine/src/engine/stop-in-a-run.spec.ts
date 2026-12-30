/**
 * What a run did to a map, and what the editor shows after Stop: the map as it
 * was made. The next Play still goes on where the run was, until Restart.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor } from 'excalibur'
import {
  ActiveLayerComponent,
  CollisionComponent,
  EditorViewModeComponent,
  EntityStatesComponent,
  PlacementIdComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { applyEditorViewMode } from '../services/editor-view.ts'
import { applyEntityUpsert, applyFlagUpsert, applyGameSystemsSet, applyItemUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const define = (id: string, components: unknown[], states?: unknown[]) =>
  ({ id, name: id, components, ...(states ? { states } : {}) }) as unknown as EntityDefinition

async function play() {
  const game = await open()
  const { engine, data, maps } = game
  applyFlagUpsert(data, { id: 'open', name: 'open', kind: 'yes-no', initial: false, scope: 'thing' })
  applyItemUpsert(data, { id: 'key', name: 'Key', kind: 'key' })
  applyEntityUpsert(
    data,
    define('pickup', [
      { type: 'item', itemId: 'key', qty: 1 },
      { type: 'trigger', on: 'walk-onto', once: true },
    ]),
  )
  applyEntityUpsert(
    data,
    define(
      'chest',
      [
        { type: 'collision' },
        { type: 'trigger', on: 'action-button' },
        { type: 'actions', actions: [{ id: 'o', type: 'set-flag', flag: 'open', value: true }] },
      ],
      [{ id: 'open', when: { flag: 'open' }, components: [{ type: 'collision', blocking: false }] }],
    ),
  )
  const enemy = (respawn: boolean) => [
    { type: 'stats', maxHp: 1 },
    { type: 'hostile', dropItemId: 'key', dropChance: 1, respawn },
  ]
  applyEntityUpsert(data, define('bat', enemy(false)))
  applyEntityUpsert(data, define('ghost', enemy(true)))
  applyGameSystemsSet(data, { 'combat-action': { enabled: true } })
  maps.room.objectPlacements = [
    place('k', 1, 'pickup'),
    place('c', 2, 'chest'),
    place('b', 3, 'bat'),
    place('g', 4, 'ghost'),
    place('g2', 5, 'ghost'),
  ]
  maps.cave.objectPlacements = []
  await engine.loadMap('room')

  const find = (id: string) => game.entities().find((e) => e.get(PlacementIdComponent)?.id === id)
  const get = (id: string) => {
    const found = find(id)
    if (!found) throw new Error(`no thing ${id}`)
    return found
  }
  return {
    ...game,
    has: (id: string) => find(id) !== undefined,
    isOpen: () => get('c').get(EntityStatesComponent)?.activeStateId === 'open',
    /** Every placed thing the editor could show, and where. */
    things: () =>
      game
        .entities()
        .filter((e) => e.has(PlacementIdComponent))
        .map((e) => {
          const at = e.get(TileTransformComponent)
          const state = e.get(EntityStatesComponent)?.activeStateId ?? '-'
          const pos = e instanceof Actor ? `${e.pos.x},${e.pos.y}` : ''
          return `${e.get(PlacementIdComponent)?.id} ${at?.tileX},${at?.tileY} ${pos} ${state} ${e.has(CollisionComponent)}`
        })
        .sort(),
    /** Take the key, open the chest, defeat an enemy of each kind, and be chased by the third. */
    adventure() {
      engine.setRuntimeMode(true)
      game.frame(3)
      const playerId = 'local'
      engine.mapEvents?.emit(EngineEvent.TRIGGER_FIRED, { entityId: get('k').id, by: 'walk-onto', playerId } as never)
      engine.mapEvents?.emit(EngineEvent.TRIGGER_FIRED, { entityId: get('c').id, by: 'action-button' } as never)
      engine.mapEvents?.emit(EngineEvent.ENTITY_DEFEATED, { who: named(get('b')) } as never)
      engine.mapEvents?.emit(EngineEvent.ENTITY_DEFEATED, { who: named(get('g')) } as never)
      const chaser = get('g2') as Actor
      const at = chaser.get(TileTransformComponent)
      if (at) at.tileY = 4
      chaser.pos.y = 72
      game.frame(3)
    },
  }
}

export default async () => {
  await describe('Stop', async () => {
    if (!DOM_AVAILABLE) return

    await it('shows the map as it was made', async () => {
      const game = await play()
      const before = game.things()
      game.adventure()
      expect([game.has('k'), game.has('b'), game.has('g'), game.isOpen()]).toStrictEqual([false, false, false, true])
      expect(game.things().filter((thing) => thing.startsWith('drop:')).length).toBe(2)
      game.engine.setRuntimeMode(false)
      game.frame(2)
      expect(game.things()).toStrictEqual(before)
    })

    await it('keeps the other layers dim', async () => {
      const game = await play()
      SessionState.set(game.scene(), new ActiveLayerComponent('other'))
      SessionState.set(game.scene(), new EditorViewModeComponent(false, true))
      applyEditorViewMode(game.scene())
      const opacity = () => (game.entities().find((e) => e.has(PlacementIdComponent)) as Actor).graphics.opacity
      const dim = opacity()
      expect(dim < 1).toBe(true)
      game.adventure()
      game.engine.setRuntimeMode(false)
      expect(opacity()).toBe(dim)
    })

    await it('leaves the undo stack alone', async () => {
      const game = await play()
      game.adventure()
      game.engine.setRuntimeMode(false)
      expect(game.engine.canUndo()).toBe(false)
    })

    await it('shows a map opened after it as it was made, too', async () => {
      const game = await play()
      const before = game.things()
      game.adventure()
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.engine.setRuntimeMode(false)
      await game.engine.loadMap('room')
      expect(game.things()).toStrictEqual(before)
    })

    await it('does not change what the next Play goes on from', async () => {
      const game = await play()
      game.adventure()
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.frame(3)
      expect([game.has('k'), game.isOpen()]).toStrictEqual([false, true])
      expect(game.engine.getRuntimeSnapshot()?.players.local?.bag.key).toBe(1)
    })

    await it('brings no enemy back twice', async () => {
      const game = await play()
      game.adventure()
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      // Longer than the five seconds after which one comes back.
      game.frame(330)
      expect(game.things().filter((thing) => thing.startsWith('g ')).length).toBe(1)
    })

    await it('and Restart begins with everything there', async () => {
      const game = await play()
      game.adventure()
      await game.engine.newGame('room')
      game.frame(1)
      expect([game.has('k'), game.has('b'), game.has('g'), game.isOpen()]).toStrictEqual([true, true, true, false])
    })
  })
}
