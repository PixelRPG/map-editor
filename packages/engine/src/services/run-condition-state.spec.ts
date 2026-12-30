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
      expect(runConditionState(record(), null).flags.open).toBe(true)
      expect(runConditionState(record(), 'lamp-1').flags.open).toBe(false)
      expect(runConditionState(record(), 'lamp-1').flags.coins).toBe(3)
    })

    await it('carries what all bags hold together', async () => {
      const now = record()
      now.players.bo.bag.key = 2
      expect(runConditionState(now, null).bag).toStrictEqual({ key: 3, rope: 2 })
    })

    await it('reads no record at all as a fresh game', async () => {
      for (const empty of [null, undefined]) {
        const state = runConditionState(empty, 'lamp-1')
        expect(Object.keys(state.flags).length).toBe(0)
        expect(Object.keys(state.bag).length).toBe(0)
        expect(state.gold).toBe(0)
      }
    })
  })
}
