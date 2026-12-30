import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter, Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { FlagSystem } from './flag.system.ts'

function rig() {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  new FlagSystem(events).onInitialize(scene.world, scene)
  const store = () => SessionState.get(scene, GameSaveStateComponent)
  const answer = (playerId: string, askId: string, optionId: string) => {
    const before = store()?.revision
    events.emit(EngineEvent.QUESTION_ANSWERED, {
      askedBy: { kind: 'thing', id: 'guard' },
      askId,
      optionId,
      playerId,
    })
    return store()?.revision !== before
  }
  const answers = () => ['ana', 'ben'].map((id) => store()?.record.players[id]?.answers ?? {})
  return { store, answer, answers }
}

export default async () => {
  await describe('what a player answered', async () => {
    await it('counts until somebody else answers the same question', async () => {
      const { answer, answers } = rig()
      answer('ana', 'way', 'left')
      answer('ana', 'name', 'Ana')
      answer('ben', 'way', 'right')
      expect(answers()).toStrictEqual([{ 'thing/guard/name': 'Ana' }, { 'thing/guard/way': 'right' }])
      answer('ana', 'way', 'right')
      expect(answers()).toStrictEqual([{ 'thing/guard/name': 'Ana', 'thing/guard/way': 'right' }, {}])
    })

    await it('is written once, however often it is said', async () => {
      const { answer } = rig()
      expect([answer('ana', 'way', 'left'), answer('ana', 'way', 'left')]).toStrictEqual([true, false])
    })

    await it('counts alone also over a save that still has an answer of each', async () => {
      const { store, answer, answers } = rig()
      for (const id of ['ana', 'ben']) store()?.playerRecord(id)
      store()?.commit(({ players }) => {
        players.ana.answers = { 'thing/guard/way': 'left' }
        players.ben.answers = { 'thing/guard/way': 'right' }
      })
      answer('ben', 'way', 'right')
      expect(answers()).toStrictEqual([{}, { 'thing/guard/way': 'right' }])
    })
  })
}
