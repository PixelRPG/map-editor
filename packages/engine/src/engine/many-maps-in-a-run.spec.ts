/**
 * A game played over many maps, to what is met last: nothing adds up on the
 * way that a run on one map alone would not show.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { PlacementIdComponent, StatsComponent, StatsRuntimeComponent } from '../components/index.ts'
import { applyEntityUpsert, applyGameSystemsSet, applyItemUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

/** How many listen on `emitter`, per event. */
const listening = (emitter: unknown) =>
  Object.fromEntries(
    Object.entries((emitter as { _listeners: Record<string, unknown[]> })._listeners)
      .map(([name, list]) => [name, list.length] as const)
      .filter(([, count]) => count > 0),
  )

/** Hearts of the hero without anything on. */
const HEARTS = 6

/** A hero in the room, and in the cave a beet that takes one heart with a touch. */
async function play() {
  Logger.getInstance().clearAppenders()
  const game = await open()
  const { engine } = game
  const add = (definition: unknown) => applyEntityUpsert(game.data, definition as EntityDefinition)
  add({ id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] })
  add({
    id: 'h1',
    name: 'hero',
    components: [
      { type: 'visual', spriteSetId: 'none', spriteId: 0 },
      { type: 'movement', tilesPerSec: 6 },
      { type: 'stats', maxHp: HEARTS },
      { type: 'hurtbox' },
      { type: 'invulnerable', afterHitMs: 800 },
    ],
  })
  add({
    id: 'beet',
    name: 'beet',
    components: [
      { type: 'stats', maxHp: 3 },
      { type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 1, respawn: false },
      { type: 'hurtbox' },
    ],
  })
  applyItemUpsert(game.data, { id: 'sword', name: 'Sword', kind: 'gear', slot: 'hand', modifiers: { attack: 2 } })
  applyItemUpsert(game.data, {
    id: 'coat',
    name: 'Coat',
    kind: 'gear',
    slot: 'body',
    modifiers: { maxHp: 1 },
  })
  applyItemUpsert(game.data, { id: 'shield', name: 'Shield', kind: 'gear', slot: 'hand', modifiers: { defense: 2 } })
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  game.maps.room.objectPlacements = [place('spawn', 0)]
  game.maps.cave.objectPlacements = [place('spawn', 0), place('beet', 5)]
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const beet = () => game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'beet') as Actor
  return {
    ...game,
    beet,
    async door(mapId: string) {
      await engine.loadMap(mapId, { keepRuntimeMode: true, spawnOverride: { tileX: 0, tileY: 3, facing: 'left' } })
      game.frame(2)
    },
    hp: () => game.heroes()[0]?.get(StatsRuntimeComponent)?.hp,
    /** Stand on the beet for `frames`. */
    touch(frames: number) {
      const hero = game.heroes()[0] as Actor
      hero.pos.x = beet().pos.x
      hero.pos.y = beet().pos.y
      game.frame(frames)
    },
  }
}

export default async () => {
  await describe('a run over many maps', async () => {
    if (!DOM_AVAILABLE) return

    await it('makes no enemy stronger that is met after it', async () => {
      const game = await play()
      for (const map of ['cave', 'room', 'cave', 'room']) await game.door(map)
      game.engine.setBagItem('local', 'sword', 1)
      game.engine.setBagItem('local', 'coat', 1)
      expect(game.heroes()[0]?.get(StatsComponent)?.attack).toBe(2)
      for (const map of ['cave', 'room', 'cave']) await game.door(map)

      const stats = game.beet().get(StatsComponent)
      expect([stats?.attack, game.beet().get(StatsRuntimeComponent)?.maxHp]).toStrictEqual([0, 3])
      expect(game.hp()).toBe(HEARTS)
      const hits: number[] = []
      game.engine.events.on(EngineEvent.DAMAGE_DEALT, ({ amount }) => void hits.push(amount))
      // One touch takes one heart, and then nothing hurts for a while.
      game.touch(10)
      expect([game.hp(), hits]).toStrictEqual([HEARTS - 1, [1]])
    })

    await it('lends no enemy the hearts or the defense of what the hero wears', async () => {
      for (const [gear, own] of [
        ['coat', { maxHp: 7, defense: 0 }],
        ['shield', { maxHp: 6, defense: 2 }],
      ] as const) {
        const game = await play()
        game.engine.setBagItem('local', gear, 1)
        await game.door('cave')
        const of = (one: Actor | undefined) => ({
          maxHp: one?.get(StatsRuntimeComponent)?.maxHp,
          defense: one?.get(StatsComponent)?.defense,
        })
        expect([gear, of(game.heroes()[0] as Actor)]).toStrictEqual([gear, own])
        expect([gear, of(game.beet())]).toStrictEqual([gear, { maxHp: 3, defense: 0 }])
      }
    })

    await it('leaves nobody listening on a map it has left, and counts gold and items once', async () => {
      const game = await play()
      const { pointers } = game.scene().engine.input
      const count = () => [game.engine.events, pointers, pointers.primary].map(listening)
      const visit = async () => {
        for (const map of ['cave', 'room']) await game.door(map)
      }
      await visit()
      const once = count()
      for (let i = 0; i < 4; i++) await visit()
      expect(count()).toStrictEqual(once)

      game.engine.mapEvents?.emit(EngineEvent.GOLD_CHANGE_REQUESTED, { amount: 10 })
      game.engine.mapEvents?.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'apple', qty: 1 })
      const mine = game.engine.getRuntimeSnapshot()?.players.local
      expect([mine?.gold, mine?.bag.apple]).toStrictEqual([10, 1])
    })
  })
}
