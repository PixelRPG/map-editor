/** A map is played as long as it is alive, on the screen or not; the one a door has put away is not. */

import { describe, expect, it } from '@gjsify/unit'
import { type Engine as ExcaliburEngine, Scene } from 'excalibur'
import { SaveSessionComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { type SaveStore, SaveWrite } from '../services/save-store.ts'
import { isPutAway } from '../services/scene-life.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'

/** Four steps of a run. */
const LONG_FRAME_MS = 100

/** Everything a tick set going has settled. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A run in the room, and what of it was saved. */
async function play() {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) map.objectPlacements = []
  })
  const { engine } = game
  const saved: string[] = []
  const write = async (_slotId: string, { mapName }: SaveFile) => {
    saved.push(mapName)
    return SaveWrite.Written
  }
  engine.setSaveStore(() => ({ write, list: async () => [] }) as unknown as SaveStore)
  engine.setRuntimeMode(true)
  game.frame(2)
  const room = game.scene()
  const excalibur = engine.excalibur as unknown as { currentScene: Scene; goToScene(key: string): Promise<void> }
  return {
    engine,
    room,
    excalibur,
    saved: async () => {
      await settled()
      return saved.splice(0)
    },
  }
}

/** How much time a long frame is for that map. */
function playedInOneFrame(scene: MapScene): number {
  const time = () => SessionState.get(scene, SaveSessionComponent)?.playTimeMs ?? 0
  const before = time()
  scene.update(scene.engine as ExcaliburEngine, LONG_FRAME_MS)
  return Math.round(time() - before)
}

const askToSave = ({ mapEvents }: MapScene) => mapEvents.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
/** The player goes, and something is new. */
function leave({ mapEvents }: MapScene): void {
  mapEvents.emit(EngineEvent.PLAYER_TILE_CHANGED, { playerId: 'local', tileX: 1, tileY: 1 } as never)
  mapEvents.emit(EngineEvent.PLAYER_LEAVES, {})
}

export default async () => {
  await describe('a map that is played while another one is on the screen', async () => {
    if (!DOM_AVAILABLE) return

    await it('plays every step of a long frame', async () => {
      const { room, excalibur } = await play()
      expect(playedInOneFrame(room)).toBe(LONG_FRAME_MS)
      excalibur.currentScene = new Scene()
      expect(playedInOneFrame(room)).toBe(LONG_FRAME_MS)
    })

    await it('saves, when it is asked to and by itself', async () => {
      const { room, excalibur, saved } = await play()
      excalibur.currentScene = new Scene()
      askToSave(room)
      expect(await saved()).toStrictEqual(['Room'])
      leave(room)
      expect(await saved()).toStrictEqual(['Room'])
    })
  })

  await describe('a map a door has put away', async () => {
    if (!DOM_AVAILABLE) return

    await it('plays no further step and saves nothing, from the switch on', async () => {
      const { engine, room, excalibur, saved } = await play()
      const goTo = excalibur.goToScene.bind(excalibur)
      const seen: unknown[] = []
      excalibur.goToScene = async (key) => {
        seen.push(isPutAway(room))
        await goTo(key)
        // The next one stands, and the old one still hears.
        askToSave(room)
        leave(room)
        seen.push(playedInOneFrame(room), await saved())
      }
      expect(isPutAway(room)).toBe(false)
      await engine.loadMap('cave', { keepRuntimeMode: true })
      expect(seen).toStrictEqual([true, LONG_FRAME_MS / 4, []])
      expect(isPutAway(engine.excalibur.currentScene)).toBe(false)
    })

    await it('is the old one, when the door leads back into the same map', async () => {
      const { engine, room } = await play()
      await engine.loadMap('room', { keepRuntimeMode: true })
      const { currentScene } = engine.excalibur
      expect(currentScene === room).toBe(false)
      expect([isPutAway(room), isPutAway(currentScene)]).toStrictEqual([true, false])
    })
  })
}
