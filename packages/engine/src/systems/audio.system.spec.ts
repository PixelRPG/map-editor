/**
 * `AudioSystem` — a sound request becomes one `play` on the backend.
 *
 * The backend is a double: what is pinned is the routing (which event, which
 * bank entry, when silent), not a decoder.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, Entity, EventEmitter, Scene } from 'excalibur'
import { CarriesComponent } from '../components/carries.component.ts'
import { GameOverStateComponent } from '../components/game-over-state.component.ts'
import { PausedComponent } from '../components/paused.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { FigureComponent } from '../components/figure.component.ts'
import { NpcWalkComponent } from '../components/npc-walk.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { FOOTSTEP_VOLUME, PEOPLE_STEP_GAIN, PEOPLE_STEP_GAP_MS } from '../services/footstep-sound.ts'
import { HIT_GAP_MS, HIT_VOLUME } from '../services/hit-sound.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { standInFor } from '../services/sound-roles.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { MapMusic } from '../types/data/MapData.ts'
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

const STEP: SoundEntry = {
  id: 'step',
  name: {},
  path: 'builtin:step',
  kind: 'sfx',
  license: 'CC0',
  url: '',
} as unknown as SoundEntry

const HURT = { ...STEP, id: 'hurt', path: 'builtin:hurt' }
const BUMP = { ...STEP, id: 'bump', path: 'builtin:bump' }

function rig(runtime = true, withBackend = true, more: SoundEntry[] = [], config: Record<string, unknown> = {}) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  if (runtime) SessionState.set(scene, new RuntimeModeComponent())
  const played: string[] = []
  const options: Array<{ volume?: number; pitch?: number }> = []
  const backend: AudioPlayer = {
    play: (entry, o) => {
      played.push(entry.id)
      options.push({ volume: o?.volume, pitch: o?.pitch })
    },
  }
  const system = new AudioSystem(events, [CHEST, PICK, STEP, ...more], withBackend ? backend : undefined, {
    ground: () => ({ surface: 'grass' }),
    config: () => config,
  })
  system.onInitialize(scene.world, scene)
  return { scene, events, system, played, options }
}

const FOREST: SoundEntry = {
  id: 'forest',
  name: {},
  path: 'builtin:forest-ambience',
  kind: 'music',
  license: 'CC0',
  url: '',
} as unknown as SoundEntry
const BIRDS: SoundEntry = { ...FOREST, id: 'birds' } as SoundEntry

function musicRig(first: MapMusic | null, reduced = false) {
  const log: string[] = []
  let playing: MapMusic | null = null
  let held = false
  const backend = {
    isReady: true,
    play: () => {},
    currentMusic: () => playing,
    startMusic: (e: SoundEntry, volume: number | undefined, fade: number) => {
      log.push(`start ${e.id} ${fade}`)
      playing = { soundId: e.id, ...(volume !== undefined ? { volume } : {}) }
    },
    stopMusic: (fade: number) => {
      log.push(`stop ${fade}`)
      playing = null
    },
    holdMusic: (next: boolean) => {
      if (next !== held) log.push(next ? 'hold' : 'go on')
      held = next
    },
  } as AudioPlayer
  /** Every map has a scene and systems of its own. */
  const enter = (music: MapMusic | null) => {
    const scene = new Scene()
    SessionState.set(scene, new RuntimeModeComponent())
    const events = new EventEmitter<EngineEventMap>()
    const system = new AudioSystem(events, [FOREST, BIRDS], backend, {
      map: () => ({ id: 'm', music: music ?? undefined }),
      reducedMotion: () => reduced,
    })
    system.onInitialize(scene.world, scene)
    events.emit(EngineEvent.PLAYER_ARRIVED, { playerId: 'local', tileX: 0, tileY: 0 })
    system.onUpdate(0)
    return { scene, system }
  }
  return { log, enter, ...enter(first) }
}

export default async () => {
  await describe('AudioSystem music', async () => {
    await it('starts on run start, keeps through a same-sound door, crossfades, stops', async () => {
      const r = musicRig({ soundId: 'forest' })
      expect(r.log).toStrictEqual(['start forest 0'])
      r.enter({ soundId: 'forest' })
      expect(r.log.length).toBe(1)
      r.enter({ soundId: 'birds' })
      expect(r.log[1]).toBe('start birds 600')
      r.enter(null)
      expect(r.log[2]).toBe('stop 600')
    })

    await it('fades out when the game is over, and does not come back', async () => {
      const r = musicRig({ soundId: 'forest' })
      SessionState.set(r.scene, new GameOverStateComponent())
      SessionState.set(r.scene, new PausedComponent(false))
      SessionState.unset(r.scene, PausedComponent)
      expect(r.log).toStrictEqual(['start forest 0', 'stop 600'])
    })

    await it('holds through a pause and goes on with the same track', async () => {
      const r = musicRig({ soundId: 'forest' })
      SessionState.set(r.scene, new PausedComponent())
      SessionState.unset(r.scene, PausedComponent)
      expect(r.log).toStrictEqual(['start forest 0', 'hold', 'go on'])
    })

    await it('glides to another volume of the same sound, and cuts there with reduced motion', async () => {
      const r = musicRig({ soundId: 'forest', volume: 0.6 })
      r.enter({ soundId: 'forest', volume: 0.3 })
      r.enter({ soundId: 'forest', volume: 0.6 })
      expect(r.log.slice(1)).toStrictEqual(['start forest 600', 'start forest 600'])
      const calm = musicRig({ soundId: 'forest', volume: 0.6 }, true)
      calm.enter({ soundId: 'forest', volume: 0.3 })
      expect(calm.log[1]).toBe('start forest 0')
    })

    await it('cuts instead of fading with reduced motion', async () => {
      const r = musicRig({ soundId: 'forest' }, true)
      r.enter({ soundId: 'birds' })
      expect(r.log[1]).toBe('start birds 0')
    })

    await it('stops when the run ends', async () => {
      const r = musicRig({ soundId: 'forest' })
      SessionState.unset(r.scene, RuntimeModeComponent)
      r.system.onUpdate(0)
      expect(r.log[1]).toBe('stop 0')
    })
  })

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
      events.emit(EngineEvent.ATTACK_SWUNG, { playerId: 'local', sound: 'chest' })
      events.emit(EngineEvent.ATTACK_SWUNG, { playerId: 'local' })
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

    await it('steps differently on grass and stone, quietly, with a pitch', async () => {
      const { events, played, options } = rig()
      events.emit(EngineEvent.WALKED_ONTO_TILE, {
        playerId: 'local',
        tileX: 1,
        tileY: 1,
        properties: { surface: 'grass' },
      })
      events.emit(EngineEvent.WALKED_ONTO_TILE, {
        playerId: 'local',
        tileX: 2,
        tileY: 1,
        properties: { surface: 'stone' },
      })
      expect(played).toStrictEqual(['step', 'step'])
      expect(options[0]?.volume).toBe(FOOTSTEP_VOLUME)
      expect(options[0]?.pitch).toBe(0)
      expect(options[1]?.pitch).toBe(200 + 55)
    })

    await it('lets a tile footstepSound win over its surface', async () => {
      const { events, played } = rig()
      events.emit(EngineEvent.WALKED_ONTO_TILE, {
        playerId: 'local',
        tileX: 0,
        tileY: 0,
        properties: { surface: 'stone', footstepSound: 'chest' },
      })
      expect(played).toStrictEqual(['chest'])
    })

    await it('walks an unknown surface with the default step and a bare tile in silence', async () => {
      const { events, played } = rig()
      events.emit(EngineEvent.WALKED_ONTO_TILE, {
        playerId: 'local',
        tileX: 0,
        tileY: 0,
        properties: { surface: 'magma' },
      })
      events.emit(EngineEvent.WALKED_ONTO_TILE, {
        playerId: 'local',
        tileX: 1,
        tileY: 0,
        properties: { walkable: true },
      })
      expect(played).toStrictEqual(['step'])
    })

    await it('makes no step outside a run or without a backend', async () => {
      const editor = rig(false)
      editor.events.emit(EngineEvent.WALKED_ONTO_TILE, {
        playerId: 'local',
        tileX: 0,
        tileY: 0,
        properties: { surface: 'grass' },
      })
      expect(editor.played.length).toBe(0)
      const none = rig(true, false)
      none.events.emit(EngineEvent.WALKED_ONTO_TILE, {
        playerId: 'local',
        tileX: 0,
        tileY: 0,
        properties: { surface: 'grass' },
      })
    })

    await it('hears people near the hero, quieter than them, and a line of friends as one', async () => {
      const { scene, events, system, played, options } = rig()
      const person = (tileX: number, walks = true) => {
        const entity = new Entity()
        entity.addComponent(new TileTransformComponent(tileX, 0, 'layer'))
        const figure = new FigureComponent({} as FigureComponent['pictures'])
        figure.moving = true
        entity.addComponent(figure)
        if (walks) entity.addComponent(new NpcWalkComponent(1, 0, 0, 0))
        scene.world.add(entity)
        return entity
      }
      const step = (entity: Entity) => {
        played.length = options.length = 0
        system.onUpdate(PEOPLE_STEP_GAP_MS)
        events.emit(EngineEvent.NPC_TILE_CHANGED, { who: named(entity) })
        return options[0]?.volume ?? 0
      }
      const [near, far, away, enemy, put] = [person(1), person(3), person(9), person(1, false), person(1)]
      const figure = put.get(FigureComponent)
      figure.moving = false
      expect(step(near)).toBe(0)
      events.emit(EngineEvent.PLAYER_ARRIVED, { playerId: 'local', tileX: 0, tileY: 0 })
      expect(step(near)).toBe(FOOTSTEP_VOLUME * PEOPLE_STEP_GAIN)
      expect(step(far) > 0 && step(far) < step(near)).toBe(true)
      expect([step(away), step(enemy), step(put)]).toStrictEqual([0, 0, 0])
      step(near)
      events.emit(EngineEvent.NPC_TILE_CHANGED, { who: named(far) })
      events.emit(EngineEvent.NPC_TILE_CHANGED, { who: named(near) })
      expect(played).toHaveLength(1)
    })

    await it('hears a hit, one swing that meets several once, and nothing without the sound', async () => {
      const { events, system, played, options } = rig(true, true, [HURT])
      const hit = (id: number) =>
        events.emit(EngineEvent.DAMAGE_DEALT, { target: { placementId: `p-${id}` }, amount: 1 })
      hit(1)
      hit(2)
      expect([played, options[0].volume]).toStrictEqual([['hurt'], HIT_VOLUME])
      system.onUpdate(HIT_GAP_MS)
      hit(1)
      expect(played).toHaveLength(2)
      const without = rig()
      without.events.emit(EngineEvent.DAMAGE_DEALT, { target: { placementId: 'p-1' }, amount: 1 })
      expect(without.played).toHaveLength(0)
    })

    await it('hears the hit, step, door and words the game has chosen, and nothing it chose to be silent', async () => {
      const door = { type: 'teleport', targetMapId: 'm', tileX: 0, tileY: 0 } as never
      const all = (config: Record<string, unknown>) => {
        const { events, played } = rig(true, true, [HURT], config)
        events.emit(EngineEvent.DAMAGE_DEALT, { target: { placementId: 'p-1' }, amount: 1 })
        events.emit(EngineEvent.WALKED_ONTO_TILE, {
          playerId: 'local',
          tileX: 1,
          tileY: 1,
          properties: { surface: 'grass' },
        })
        events.emit(EngineEvent.TELEPORT_REQUESTED, door)
        events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hi' } as never)
        return played
      }
      expect(all({})).toStrictEqual(['hurt', 'step'])
      expect(all({ hit: 'chest', step: 'pick-up', door: 'step', words: 'hurt' })).toStrictEqual([
        'chest',
        'pick-up',
        'step',
        'hurt',
      ])
      expect(all({ hit: '', step: '' })).toStrictEqual([])
    })

    await it('hears a lift, a throw, a thing that breaks and stars, each once', async () => {
      const { scene, events, system, played, options } = rig(true, true, [HURT, BUMP])
      const [hero, friend, stone] = [new Entity(), new Actor(), new Actor()]
      const over = () => new CarriesComponent(stone, 'l', { tileX: 0, tileY: 0 })
      const frame = () => system.onUpdate(16)
      // Over a head already when the map comes into sight.
      friend.addComponent(over())
      scene.world.add(friend)
      frame()
      expect(played).toStrictEqual([])
      scene.world.add(hero)
      hero.addComponent(over())
      frame()
      // As on a device that looks on, when there is room to throw it now.
      hero.removeComponent(CarriesComponent, true)
      hero.addComponent(over())
      frame()
      expect([played, options]).toStrictEqual([['step'], [standInFor('lift', 'step')?.bend]])
      const throwing = { playerId: 'local', placementId: 'stone' }
      const target = { placementId: 'wolf' }
      events.emit(EngineEvent.THING_THROWN, { ...throwing, steps: 3 })
      events.emit(EngineEvent.THING_HIT, { ...throwing, target, hit: 'stars' })
      events.emit(EngineEvent.THING_BROKE, { placementId: 'stone' })
      expect(played).toStrictEqual(['step', 'step', 'hurt', 'bump'])
      hero.removeComponent(CarriesComponent, true)
      frame()
      hero.addComponent(over())
      frame()
      expect(played.at(-1)).toBe('step')
      expect(played).toHaveLength(5)
    })

    await it('hears a splash, and a step where the game has no such sound yet', async () => {
      const lands = (more: SoundEntry[], config = {}) => {
        const { events, played, options } = rig(true, true, more, config)
        events.emit(EngineEvent.THING_SPLASHED, { placementId: 'stone', tileX: 1, tileY: 1 })
        return [played, options.map(({ pitch }) => pitch)]
      }
      const SPLASH = { ...BUMP, id: 'splash' }
      expect(lands([SPLASH])).toStrictEqual([['splash'], [undefined]])
      expect(lands([])).toStrictEqual([['step'], [standInFor('splash', 'step')?.bend.pitch]])
      expect(lands([SPLASH], { splash: '' })).toStrictEqual([[], []])
    })

    await it('hears a throw that takes a heart as one hit', async () => {
      const { events, played } = rig(true, true, [HURT])
      const target = { placementId: 'wolf' }
      events.emit(EngineEvent.DAMAGE_DEALT, { target, amount: 1 })
      events.emit(EngineEvent.THING_HIT, { playerId: 'local', placementId: 'stone', target, hit: 'heart' })
      expect(played).toStrictEqual(['hurt'])
    })

    await it('plays what the game chose for carrying as it is, and nothing without the sound', async () => {
      const lands = (config: Record<string, unknown>) => {
        const { events, played, options } = rig(true, true, [], config)
        events.emit(EngineEvent.THING_THROWN, { playerId: 'local', placementId: 'pot', steps: 2 })
        events.emit(EngineEvent.THING_BROKE, { placementId: 'pot' })
        return [played, options.map(({ pitch }) => pitch)]
      }
      expect(lands({})).toStrictEqual([['step'], [standInFor('throw', 'step')?.bend.pitch]])
      expect(lands({ throw: 'step', break: 'chest' })).toStrictEqual([
        ['step', 'chest'],
        [undefined, undefined],
      ])
      expect(lands({ throw: '', break: 'gone' })).toStrictEqual([[], []])
    })

    await it('has no caption for a sound that stands in under another name', async () => {
      const shown = (config: Record<string, unknown>) => {
        const names: string[] = []
        const bank = [
          { ...STEP, name: { en: 'Footstep' } },
          { ...BUMP, name: { en: 'Bump' } },
        ]
        const scene = new Scene()
        SessionState.set(scene, new RuntimeModeComponent())
        const events = new EventEmitter<EngineEventMap>()
        const system = new AudioSystem(
          events,
          bank,
          { play: () => {}, cueVisible: () => true },
          { config: () => config },
        )
        system.onInitialize(scene.world, scene)
        const { cue } = system as unknown as { cue: { items: readonly { text: string }[] } }
        events.emit(EngineEvent.THING_THROWN, { playerId: 'local', placementId: 'pot', steps: 2 })
        events.emit(EngineEvent.THING_BROKE, { placementId: 'pot' })
        for (const { text } of cue.items) names.push(text)
        return names
      }
      expect(shown({})).toStrictEqual(['Bump'])
      expect(shown({ throw: 'step' })).toStrictEqual(['Footstep', 'Bump'])
    })

    await it('stops listening once disposed', async () => {
      const { events, system, played } = rig()
      system.dispose()
      events.emit(EngineEvent.PLAY_SFX_REQUESTED, { sound: 'chest' })
      expect(played.length).toBe(0)
    })
  })
}
