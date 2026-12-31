/** What goes off once in a visit, while the players are on several maps: a visit belongs to its map, whoever is on it. */

import { describe, expect, it } from '@gjsify/unit'
import type { SaveFile } from '../format/save-file.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { EngineEvent } from '../types/index.ts'
import { apart } from './apart-rig.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { later, SECOND, THIRD } from './seated-rig.ts'
import { ME, type Tile } from './two-heroes-rig.ts'

/** Begins by itself, and counts how often it did. */
const story = (id: string, at: Tile) => ({
  id,
  at,
  components: [
    { type: 'trigger', on: 'auto' },
    { type: 'actions', actions: [{ id: 'count', type: 'change-counter', flag: id, amount: 1 }] },
  ],
})

/** I and the third player are in the room, the second one is in the cave, and each map has told its story. */
async function told() {
  const game = await apart({ here: [THIRD], inRoom: [story('at-home', [1, 1])], things: [story('drip', [2, 2])] })
  const { engine, loader, frame, scene, saved } = game
  frame(8)
  const counted = () => ['at-home', 'drip'].map((id) => Number(engine.getRuntimeSnapshot()?.flags[id]))
  const before = counted()
  // The rig begins a run before this one, which has told the first of them too.
  expect(before.every((times) => times > 0)).toBe(true)
  return {
    ...game,
    /** How often each story was told again. */
    again: () => counted().map((times, i) => times - before[i]),
    async takes(playerId: string, targetMapId: string) {
      const door = { targetMapId, targetTileX: 8, targetTileY: 8, playerId }
      ;(scene() as MapScene).mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, door)
      for (let i = 0; i < 60 && loader.isChanging; i++) await later()
      frame(8)
    },
    async save(): Promise<SaveFile> {
      await saved()
      engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      const file = (await saved()).at(-1)
      if (!file) throw new Error('nothing was saved')
      return file
    },
    async load(file: SaveFile) {
      expect(await engine.loadSave(file)).toBe(null)
      for (let i = 0; i < 60 && loader.isChanging; i++) await later()
      frame(8)
    },
  }
}

export default async () => {
  await describe('a visit to a map', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes on after a load, though somebody else went through a door meanwhile', async () => {
      const game = await told()
      await game.takes(THIRD, 'cellar')
      await game.load(await game.save())
      expect([game.engine.currentMapId, game.again()]).toStrictEqual(['room', [0, 0]])
    })

    await it('goes on after a load on the map I came to where somebody was already', async () => {
      const game = await told()
      await game.takes(THIRD, 'cellar')
      await game.takes(ME, 'cave')
      const file = await game.save()
      expect(file.record.players[SECOND].mapId).toBe('cave')
      await game.load(file)
      expect([game.engine.currentMapId, game.again()]).toStrictEqual(['cave', [0, 0]])
    })

    await it('goes on from a save of an older build, which kept it with the first player', async () => {
      const game = await told()
      const { record, ...file } = await game.save()
      const { wentOff, ...world } = record.world
      expect(wentOff).toStrictEqual({ room: ['at-home'], cave: ['drip'] })
      const players = Object.fromEntries(
        Object.entries(record.players).map(([id, one]) => [id, { ...one, wentOff: id === ME ? wentOff?.room : [] }]),
      )
      await game.load({ ...file, record: { ...record, world, players } })
      // It knew one list only, so the cave, where the second player is again, begins a new visit.
      expect(game.again()).toStrictEqual([0, 1])
    })

    await it('is a new one through a door, also after a load', async () => {
      const game = await told()
      await game.load(await game.save())
      // The load brings the second player back to the cave, and with them there it would be the visit of before.
      game.sit(THIRD)
      game.frame(2)
      expect(game.maps()).toBe(1)
      await game.engine.loadMap('cave', { keepRuntimeMode: true })
      game.frame(8)
      expect(game.again()).toStrictEqual([0, 1])
      await game.engine.loadMap('room', { keepRuntimeMode: true })
      game.frame(8)
      expect(game.again()).toStrictEqual([1, 1])
    })
  })
}
