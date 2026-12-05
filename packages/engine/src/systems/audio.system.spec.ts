/**
 * `AudioSystem` — a sound request becomes one `play` on the backend.
 *
 * The backend is a double: what is pinned is the routing (which event, which
 * bank entry, when silent), not a decoder.
 */

import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter, Scene } from 'excalibur'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { AudioSystem } from './audio.system.ts'

const CHEST: SoundEntry = {
  id: 'chest',
  name: {},
  path: 'builtin:chest',
  kind: 'sfx',
  license: 'CC0',
  url: '',
} as unknown as SoundEntry
const PICK: SoundEntry = {
  id: 'pick-up',
  name: {},
  path: 'builtin:pick-up',
  kind: 'sfx',
  license: 'CC0',
  url: '',
} as unknown as SoundEntry

function rig(runtime = true, withBackend = true) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  if (runtime) SessionState.set(scene, new RuntimeModeComponent())
  const played: string[] = []
  const backend: AudioPlayer = { play: (entry) => void played.push(entry.id) }
  const system = new AudioSystem(events, [CHEST, PICK], withBackend ? backend : undefined)
  system.onInitialize(scene.world, scene)
  return { events, system, played }
}

export default async () => {
  await describe('AudioSystem', async () => {
    await it('plays the resolved entry once for a play-sfx action', async () => {
      const { events, played } = rig()
      events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: 'chest' })
      expect(played).toStrictEqual(['chest'])
    })

    await it('plays an item pickupSound and a weapon swing sound', async () => {
      const { events, played } = rig()
      events.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'gem', qty: 1, pickupSound: 'pick-up' })
      events.emit(EngineEvent.ITEM_PICKED_UP, { itemId: 'gem', qty: 1 })
      events.emit(EngineEvent.ATTACK_SWUNG, { sourceId: 1, sound: 'chest' })
      events.emit(EngineEvent.ATTACK_SWUNG, { sourceId: 1 })
      expect(played).toStrictEqual(['pick-up', 'chest'])
    })

    await it('stays silent outside a run, without a backend and for unknown ids', async () => {
      const editor = rig(false)
      editor.events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: 'chest' })
      expect(editor.played.length).toBe(0)

      const none = rig(true, false)
      none.events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: 'chest' })

      const unknown = rig()
      unknown.events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: 'nope' })
      unknown.events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: 'nope' })
      expect(unknown.played.length).toBe(0)
    })

    await it('stops listening once disposed', async () => {
      const { events, system, played } = rig()
      system.dispose()
      events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: 'chest' })
      expect(played.length).toBe(0)
    })
  })
}
