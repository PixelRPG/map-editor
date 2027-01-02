import { describe, expect, it } from '@gjsify/unit'
import { type Engine, Scene } from 'excalibur'

import { setWorldAlive } from '../services/runtime-mode.ts'
import { type Seat, seatPlayers } from '../services/seats.ts'
import { ENTITY_UPSERT_KIND, GAME_SYSTEMS_SET_KIND } from '../sync/project-operations.ts'
import { mayChangeProjectNow } from './led-payload.ts'

const ME: Seat = { playerId: 'me', source: { kind: 'keyboard', part: 'whole' } }
const MIA: Seat = { playerId: 'mia', source: { kind: 'line', name: 'Mia' } }

function sceneWith(seats: Seat[], isAlive: boolean): Scene {
  const scene = new Scene()
  scene.engine = {} as Engine
  seatPlayers(scene.engine, seats, ME.playerId)
  setWorldAlive(scene, isAlive)
  return scene
}

export default async () => {
  await describe('an edit of the project in a run', async () => {
    await it('waits while friends play if their game cannot take it up', async () => {
      const mayOn = (scene: Scene) =>
        [ENTITY_UPSERT_KIND, GAME_SYSTEMS_SET_KIND].map((kind) => mayChangeProjectNow(scene, kind))
      expect(mayOn(sceneWith([ME, MIA], true))).toStrictEqual([true, false])
      expect(mayOn(sceneWith([ME], true))).toStrictEqual([true, true])
      expect(mayOn(sceneWith([ME, MIA], false))).toStrictEqual([true, true])
    })
  })
}
