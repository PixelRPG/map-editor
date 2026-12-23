import { describe, expect, it } from '@gjsify/unit'

import { emptySaveRecord, type GameSaveRecord } from '../components/game-save-state.component.ts'
import { runConditionState } from './run-condition-state.ts'

function record(): GameSaveRecord {
  const out = emptySaveRecord()
  out.world.flags = { open: true, coins: 3 }
  out.world.things['lamp-1'] = { open: false }
  out.players.ana = {
    mapId: null,
    tileX: null,
    tileY: null,
    facing: null,
    bag: { key: 1 },
    gold: 7,
    equipped: {},
    components: {},
    wentOff: [],
  }
  out.players.bo = {
    mapId: null,
    tileX: null,
    tileY: null,
    facing: null,
    bag: { rope: 2 },
    gold: 1,
    equipped: {},
    components: {},
    wentOff: [],
  }
  return out
}

export default async () => {
  await describe('runConditionState', async () => {
    await it('reads the world flags with the placement’s own layered on top', async () => {
      expect(runConditionState(record(), null, 'ana').flags.open).toBe(true)
      expect(runConditionState(record(), 'lamp-1', 'ana').flags.open).toBe(false)
      expect(runConditionState(record(), 'lamp-1', 'ana').flags.coins).toBe(3)
    })

    await it('carries ONE player’s bag and gold, never the union', async () => {
      const ana = runConditionState(record(), null, 'ana')
      expect(ana.bag.key).toBe(1)
      expect(ana.bag.rope).toBe(undefined)
      expect(ana.gold).toBe(7)

      const bo = runConditionState(record(), null, 'bo')
      expect(bo.bag.key).toBe(undefined)
      expect(bo.gold).toBe(1)
    })

    await it('reads a player who has never spawned as carrying nothing', async () => {
      const nobody = runConditionState(record(), null, 'cid')
      expect(Object.keys(nobody.bag).length).toBe(0)
      expect(nobody.gold).toBe(0)
    })

    await it('reads no record at all as a fresh game', async () => {
      for (const empty of [null, undefined]) {
        const state = runConditionState(empty, 'lamp-1', 'ana')
        expect(Object.keys(state.flags).length).toBe(0)
        expect(Object.keys(state.bag).length).toBe(0)
        expect(state.gold).toBe(0)
      }
    })
  })
}
