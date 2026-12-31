/**
 * The three questions of a scene, and the two calls that turn their answers.
 *
 * A bare Excalibur `Scene`: the questions are about the session-singleton
 * alone, and nothing here needs a map.
 */

import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'

import { PausedComponent } from '../components/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { isCollisionActive } from './collision-mode.ts'
import { setOpenStroke } from './open-stroke.ts'
import {
  applyRuntimeMode,
  areToolsHere,
  isPlayedHere,
  isWorldAlive,
  setToolsHere,
  setWorldAlive,
  whenPlayTurns,
  whenToolsTurn,
  whenWorldTurns,
} from './runtime-mode.ts'

/** A scene as `MapScene` begins: the tools, and a world that stands still. */
function editedScene(): Scene {
  const scene = new Scene()
  setToolsHere(scene, true)
  return scene
}

const answers = (scene: Scene) => ({
  alive: isWorldAlive(scene),
  played: isPlayedHere(scene),
  tools: areToolsHere(scene),
})

export default async () => {
  await describe('the three questions of a scene', async () => {
    await it('answers them for the editor, for a run and after Stop', async () => {
      const scene = editedScene()
      expect(answers(scene)).toStrictEqual({ alive: false, played: false, tools: true })
      applyRuntimeMode(scene, true)
      expect(answers(scene)).toStrictEqual({ alive: true, played: true, tools: false })
      applyRuntimeMode(scene, false)
      expect(answers(scene)).toStrictEqual({ alive: false, played: false, tools: true })
    })

    await it('says of somebody who builds in a world that is alive that they do not play', async () => {
      const scene = editedScene()
      setWorldAlive(scene, true)
      expect(answers(scene)).toStrictEqual({ alive: true, played: false, tools: true })
      setToolsHere(scene, false)
      expect(answers(scene)).toStrictEqual({ alive: true, played: true, tools: false })
    })

    await it('has nobody both play and build at any moment of Play and Stop', async () => {
      const scene = editedScene()
      const seen: string[] = []
      const stops = [
        whenWorldTurns(scene, (isAlive) => seen.push(`world ${isAlive}, tools ${areToolsHere(scene)}`)),
        whenToolsTurn(scene, (areHere) => seen.push(`tools ${areHere}, world ${isWorldAlive(scene)}`)),
      ]
      seen.length = 0
      applyRuntimeMode(scene, true)
      applyRuntimeMode(scene, false)
      for (const stop of stops) stop()
      expect(seen).toStrictEqual([
        'tools false, world false',
        'world true, tools false',
        'world false, tools false',
        'tools true, world false',
      ])
    })

    await it('tells of playing once at once and with every turn of the world', async () => {
      const scene = editedScene()
      const told: boolean[] = []
      const stop = whenPlayTurns(scene, (isPlayed) => told.push(isPlayed))
      expect(told).toStrictEqual([false])
      applyRuntimeMode(scene, true)
      applyRuntimeMode(scene, false)
      expect(told).toStrictEqual([false, true, false])
      // A restart ends and begins the world within one tick, and both are heard.
      applyRuntimeMode(scene, true)
      setWorldAlive(scene, false)
      setWorldAlive(scene, true)
      expect(told).toStrictEqual([false, true, false, true, false, true])
      stop()
      applyRuntimeMode(scene, false)
      expect(told.length).toBe(6)
    })

    await it('tells of playing when the tools come and go in a world that is alive, and only then', async () => {
      const scene = editedScene()
      const told: boolean[] = []
      whenPlayTurns(scene, (isPlayed) => told.push(isPlayed))
      // The world stands still: the tools change nothing about who plays.
      setToolsHere(scene, false)
      setToolsHere(scene, true)
      expect(told).toStrictEqual([false])
      applyRuntimeMode(scene, true)
      setToolsHere(scene, true)
      setToolsHere(scene, false)
      expect(told).toStrictEqual([false, true, false, true])
    })

    await it('turns the walls and ends a pause with the world', async () => {
      const scene = editedScene()
      setWorldAlive(scene, true)
      expect(isCollisionActive(scene)).toBe(true)
      SessionState.set(scene, new PausedComponent())
      setWorldAlive(scene, false)
      expect([isCollisionActive(scene), SessionState.get(scene, PausedComponent)]).toStrictEqual([false, null])
    })

    await it('makes an open stroke a step before the tools turn', async () => {
      const scene = editedScene()
      const finished: string[] = []
      setOpenStroke(scene, { finish: () => finished.push(`tools ${areToolsHere(scene)}`), under: (change) => change() })
      setToolsHere(scene, false)
      expect(finished).toStrictEqual(['tools true'])
    })
  })
}
