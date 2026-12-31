/** What somebody leaves on the floor (`leave-trace`), in a played project: whose, how far, where it stays and where it goes. */

import { describe, expect, it } from '@gjsify/unit'
import { Rectangle, type Actor, type Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { tileStoodOn } from '../services/heroes.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { until } from '../until.test-data.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { play, SECOND } from './seated-rig.ts'
import { playTwo } from './two-devices-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

const TILE = 16
const PICTURE = { spriteSetId: 'floor', spriteId: 1 }
type Trace = Omit<Extract<ActionData, { type: 'leave-trace' }>, 'id' | 'type'>
const trace = (more: Partial<Trace> = {}) =>
  ({ id: 'trace', type: 'leave-trace', ...PICTURE, tiles: 3, ...more }) as ActionData
const flag: ActionData = { id: 'on', type: 'set-flag', flag: 'went-on', value: true }

/** Spilled flour beside me, and what happens to whoever comes off it. */
const flour = (actions: ActionData[]) => ({
  id: 'flour',
  at: [6, 5] as Tile,
  components: [
    { type: 'trigger', on: 'walk-off' },
    { type: 'actions', actions },
  ],
})

/** Where something lies in this scene, as it is drawn. */
const lyingIn = (scene: Scene) =>
  scene.world.entities.filter(({ name, isActive }) => name === 'trace' && isActive) as Actor[]
const floorOf = (scene: Scene) =>
  lyingIn(scene).map(({ pos }) => `${Math.floor(pos.x / TILE)},${Math.floor(pos.y / TILE)}`)
/** How far each is turned, in degrees with the clock. */
const turnsOf = (scene: Scene) => lyingIn(scene).map(({ rotation }) => Math.round((rotation * 180) / Math.PI) % 360)

async function enter(actions: ActionData[], others: string[] = []) {
  const sheet = {
    data: { id: 'floor', sprites: [] },
    sprites: { 1: new Rectangle({ width: TILE, height: TILE }) },
    animations: {},
  } as unknown as SpriteSetResource
  const game = await play(others, { sheets: { floor: sheet }, things: [flour(actions)] })
  return {
    ...game,
    floor: () => floorOf(game.scene()),
    turns: () => turnsOf(game.scene()),
    /** One tile after the other, as the feet tell it. */
    go(playerId: string, ...tiles: Tile[]) {
      for (const tile of tiles) {
        const { tileX, tileY } = tileStoodOn(game.heroOf(playerId)) ?? { tileX: 0, tileY: 0 }
        game.engine.mapEvents?.emit(EngineEvent.PLAYER_TILE_CHANGED, {
          playerId,
          tileX: tile[0],
          tileY: tile[1],
          previous: { tileX, tileY },
          facing: 'down',
        })
        game.put(playerId, tile)
        game.frame(2)
      }
    },
    async goTo(targetMapId: string, [targetTileX, targetTileY]: Tile) {
      const before = game.scene()
      game.engine.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, {
        targetMapId,
        targetTileX,
        targetTileY,
        playerId: ME,
      })
      await until(() => game.scene() !== before)
      game.frame(2)
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a trace on the floor', async () => {
    await it('is on each tile whoever began it walks off, as many as it lasts, and nobody waits for it', async () => {
      const game = await enter([trace(), flag], [SECOND])
      let went = false
      game.engine.events.on(EngineEvent.FLAG_SET, () => {
        went = true
      })
      game.go(ME, [6, 5], [7, 5])
      expect([went, game.floor()]).toStrictEqual([true, []])
      game.go(SECOND, [3, 3], [3, 4])
      game.go(ME, [8, 5], [9, 5], [9, 6], [9, 7])
      expect(game.floor()).toStrictEqual(['7,5', '8,5', '9,5'])
    })

    await it('points the way they went, wherever they look', async () => {
      const game = await enter([trace({ tiles: 9 })])
      // The feet say 'down' the whole way, as those of somebody who is pushed do.
      game.go(ME, [6, 5], [7, 5], [7, 4], [6, 4], [6, 5], [6, 6])
      expect(game.floor()).toStrictEqual(['7,5', '7,4', '6,4', '6,5'])
      expect(game.turns()).toStrictEqual([0, 270, 180, 180])
      game.go(ME, [7, 6], [8, 6])
      expect(game.turns().slice(-2)).toStrictEqual([90, 90])
    })

    await it('goes on behind a door, lies there when one comes back, and is gone in a new run', async () => {
      const game = await enter([trace({ tiles: 4 })])
      game.go(ME, [6, 5], [7, 5], [8, 5])
      expect(game.floor()).toStrictEqual(['7,5'])
      await game.goTo('cave', [4, 4])
      expect(game.floor()).toStrictEqual([])
      game.go(ME, [4, 5])
      expect(game.floor()).toStrictEqual(['4,4'])
      await game.goTo('room', [9, 9])
      expect(game.floor()).toStrictEqual(['7,5'])
      // It is in no save.
      const { record } = SessionState.get(game.scene(), GameSaveStateComponent) as GameSaveStateComponent
      expect(JSON.stringify(record).includes('floor')).toBe(false)
      game.engine.events.emit(EngineEvent.NEW_GAME_REQUESTED, { here: true })
      await until(() => game.floor().length === 0)
      game.go(ME, [2, 2], [2, 3])
      expect(game.floor()).toStrictEqual([])
    })

    await it('goes with the end of the run', async () => {
      const game = await enter([trace()])
      game.go(ME, [6, 5], [7, 5], [8, 5])
      game.engine.setRuntimeMode(false)
      expect(game.floor()).toStrictEqual([])
    })

    await it('does nothing without a picture, for no tile or with a sheet that is gone, and the list goes on', async () => {
      for (const one of [{ spriteSetId: undefined }, { tiles: 0 }, { spriteSetId: 'gone' }]) {
        const game = await enter([trace(one), flag])
        let went = false
        game.engine.events.on(EngineEvent.FLAG_SET, () => {
          went = true
        })
        game.go(ME, [6, 5], [7, 5], [8, 5], [9, 5])
        expect([went, game.floor()]).toStrictEqual([true, []])
      }
    })
  })

  await describe('a trace on the floor, for whoever plays at another device', async () => {
    await it('is there as well', async () => {
      const rig = await playTwo()
      const lies = (at: 'leader' | 'guest') =>
        SessionState.get(rig[at].game.scene(), GameSaveStateComponent)?.traces.lying.map((one) => [
          one.mapId,
          one.tileX,
          one.picture,
          one.towards,
        ])
      const { mapEvents } = rig.leader.game.engine
      mapEvents?.emit(EngineEvent.TRACE_REQUESTED, { playerId: ME, picture: PICTURE, tiles: 2 })
      const step = (tileX: number) =>
        mapEvents?.emit(EngineEvent.PLAYER_TILE_CHANGED, {
          playerId: ME,
          tileX: tileX + 1,
          tileY: 5,
          previous: { tileX, tileY: 5 },
        })
      for (const tileX of [5, 6, 7]) step(tileX)
      await rig.pass(400)
      const both = [5, 6].map((tileX) => ['room', tileX, PICTURE, 'right'])
      expect([lies('leader'), lies('guest')]).toStrictEqual([both, both])
    })
  })
}
