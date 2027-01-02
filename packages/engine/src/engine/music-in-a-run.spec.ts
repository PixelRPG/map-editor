/**
 * Which music a run that is really played asks for, and when. The device that
 * would play it is stood in for: it only writes down what it is told.
 */
import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { EditZoneCommand, PaintZoneCommand } from '../commands/index.ts'
import { TitleStateComponent } from '../components/index.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition, MapMusic, ZoneData, ZoneRun } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, hero, open, place } from './played-project.ts'
import { settled } from './played-saves.ts'

/** 37 frames of 16 ms are just short of the 600 ms, and one more is past them. */
const ALMOST = 37

/** Columns `first` to `last` of a map with 6 rows. */
const columns = (first: number, last: number): ZoneRun[] => [0, 1, 2, 3, 4, 5].map((row) => [row, first, last])
const zone = (id: string, first: number, last: number, music?: MapMusic): ZoneData => ({
  id,
  name: id,
  ...(music && { music }),
  cells: columns(first, last),
})
const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }

function device(log: string[]): AudioPlayer & { isReady: boolean; dispose(): void } {
  let playing: MapMusic | null = null
  return {
    isReady: true,
    play: () => {},
    currentMusic: () => playing,
    startMusic(entry, volume, fade) {
      log.push(`${entry.id}${volume === undefined ? '' : ` at ${volume}`}, fade ${fade}`)
      playing = { soundId: entry.id, ...(volume !== undefined && { volume }) }
    },
    stopMusic(fade) {
      if (playing) log.push(`stop, fade ${fade}`)
      playing = null
    },
    holdMusic: () => {},
    dispose() {
      playing = null
    },
  }
}

/** The room has a song and, from column 3 on, a pond with a sound of its own. The cave has its own song. */
async function game({ spawn = 1 } = {}) {
  const played = await open()
  const { engine, data, maps } = played
  applyEntityUpsert(data, spawnPoint as unknown as EntityDefinition)
  const plain = hero('h1', 2)
  applyEntityUpsert(data, { ...plain, components: [...plain.components, { type: 'stats', maxHp: 3 }] } as never)
  applyGameSystemsSet(data, { audio: { enabled: true }, 'combat-action': { enabled: true } })
  data.sounds = ['song', 'pond', 'reeds', 'drip'].map((id) => ({ id, name: id, path: `${id}.ogg`, kind: 'music' }))
  for (const map of Object.values(maps)) map.objectPlacements = [place('spawn', spawn)]
  maps.room.music = { soundId: 'song' }
  maps.room.zones = [zone('pond', 3, 5, { soundId: 'pond' })]
  maps.cave.music = { soundId: 'drip' }

  const heard: string[] = []
  const { loader } = engine as unknown as { loader: { sounds: { service: unknown; load(): Promise<void> } } }
  const devices: ReturnType<typeof device>[] = []
  let loads = true
  const { sounds } = loader
  sounds.load = async () => {
    if (sounds.service) return
    const next = device(heard)
    next.isReady = loads
    devices.push(next)
    sounds.service = next
  }
  await engine.loadMap('room')

  const stand = (tileX: number) => {
    const actor = played.heroes()[0] as Actor
    actor.pos.x = tileX * 16 + 8
    played.frame()
  }
  return {
    ...played,
    heard,
    stand,
    /** What was asked for since the last time. */
    news: () => heard.splice(0),
    slowDevice() {
      loads = false
    },
    deviceReady() {
      for (const each of devices) each.isReady = true
    },
    play(frames = 2) {
      engine.setRuntimeMode(true)
      played.frame(frames)
    },
    door: (mapId: string, tileX: number) =>
      engine.loadMap(mapId, { keepRuntimeMode: true, spawnOverride: { tileX, tileY: 3, facing: 'left' } }),
    die: () => engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(played.heroes()[0]), amount: 9 }),
  }
}

/** A list on the map reaches a step for other music. */
const change = ({ engine }: Awaited<ReturnType<typeof game>>, music: MapMusic | null | 'map') =>
  engine.mapEvents?.emit(EngineEvent.MUSIC_CHANGE_REQUESTED, { music })
const reeds: MapMusic = { soundId: 'reeds' }

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('music that somebody who builds gives the map in a run', async () => {
    await it('is heard at once with a fade, and ends the same way when it is taken away', async () => {
      const g = await game()
      g.play()
      g.news()
      g.maps.room.music = reeds
      g.engine.mapAirChanged('room')
      g.frame()
      expect(g.news()).toStrictEqual(['reeds, fade 600'])
      g.maps.room.music = undefined
      g.engine.mapAirChanged('room')
      g.frame()
      expect(g.news()).toStrictEqual(['stop, fade 600'])
    })

    await it('is heard at once in an area that is drawn around the hero, given its music or taken away', async () => {
      const g = await game()
      g.play()
      g.news()
      const { engine } = g
      const after = (edit: () => unknown) => {
        edit()
        g.frame(2)
        return g.news()
      }
      const paint = () => {
        engine.executeCommand(new PaintZoneCommand({ zoneId: 'pond', cells: columns(0, 2), previous: [] }))
      }
      expect(after(paint)).toStrictEqual(['pond, fade 600'])
      expect(after(() => engine.undo())).toStrictEqual(['song, fade 600'])
      expect(after(() => engine.redo())).toStrictEqual(['pond, fade 600'])
      expect(after(() => engine.editZone('pond', { music: reeds }))).toStrictEqual(['reeds, fade 600'])
      expect(after(() => engine.undo())).toStrictEqual(['pond, fade 600'])
      expect(after(() => engine.removeZone('pond'))).toStrictEqual(['song, fade 600'])
    })

    await it('is not heard in an area with its own, on another map, or while nobody plays', async () => {
      const g = await game()
      g.maps.room.music = reeds
      g.engine.mapAirChanged('room')
      g.frame()
      expect(g.news()).toStrictEqual([])
      g.play()
      g.stand(4)
      g.frame(60)
      g.news()
      g.maps.room.music = { soundId: 'song' }
      g.engine.mapAirChanged('room')
      g.maps.cave.music = reeds
      g.engine.mapAirChanged('cave')
      g.frame()
      expect(g.news()).toStrictEqual([])
    })
  })

  await describe('music that an action changes', async () => {
    await it('is heard at once, stays behind a door, and gives way to an area with its own', async () => {
      const g = await game()
      g.play()
      g.news()
      change(g, reeds)
      g.frame()
      expect(g.news()).toStrictEqual(['reeds, fade 600'])
      g.stand(4)
      g.frame(60)
      expect(g.news()).toStrictEqual(['pond, fade 600'])
      await g.door('cave', 1)
      g.frame(60)
      expect(g.news()).toStrictEqual(['drip, fade 600'])
      await g.door('room', 1)
      g.frame(60)
      expect(g.news()).toStrictEqual(['reeds, fade 600'])
    })

    await it('plays on where the hero stands in such an area, and is there when they leave it', async () => {
      const g = await game({ spawn: 4 })
      g.play()
      g.news()
      change(g, reeds)
      g.frame(60)
      expect(g.news()).toStrictEqual([])
      g.stand(1)
      g.frame(60)
      expect(g.news()).toStrictEqual(['reeds, fade 600'])
    })

    await it('can be silence, and the own music of the map again', async () => {
      const g = await game()
      g.play()
      g.news()
      change(g, null)
      g.frame(60)
      expect(g.news()).toStrictEqual(['stop, fade 600'])
      g.stand(2)
      g.frame(60)
      expect(g.news()).toStrictEqual([])
      change(g, 'map')
      g.frame()
      expect(g.news()).toStrictEqual(['song, fade 0'])
    })

    await it('is the own music of the map where the game has no such sound', async () => {
      const g = await game()
      g.play()
      g.news()
      change(g, { soundId: 'gone' })
      g.frame(60)
      expect(g.news()).toStrictEqual([])
    })

    await it('is in the save, and not in a new game', async () => {
      const g = await game()
      g.engine.setSaveStore(memorySaves())
      g.play()
      change(g, reeds)
      g.frame()
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      await g.engine.newGame()
      g.frame(60)
      expect(g.news().at(-1)).toBe('song, fade 0')
      g.engine.setRuntimeMode(false)
      g.news()
      expect(await g.engine.loadSlot('1')).toBe(null)
      g.frame(60)
      expect(g.news()).toStrictEqual(['reeds, fade 0'])
    })
  })

  await describe('the music as the hero arrives', async () => {
    await it('is the zone at once, on the spawn point', async () => {
      const g = await game({ spawn: 4 })
      g.play(60)
      expect(g.news()).toStrictEqual(['pond, fade 0'])
    })

    await it('is the one of the map outside of every zone', async () => {
      const g = await game()
      g.play(60)
      expect(g.news()).toStrictEqual(['song, fade 0'])
    })

    await it('is the zone behind a door, and the map behind another', async () => {
      const g = await game()
      await g.door('cave', 1)
      g.play()
      expect(g.news()).toStrictEqual(['drip, fade 0'])
      await g.door('room', 4)
      g.frame(60)
      expect(g.news()).toStrictEqual(['pond, fade 600'])
      await g.door('room', 1)
      g.frame(60)
      expect(g.news()).toStrictEqual(['song, fade 600'])
    })

    await it('goes on through a door between two places with the same sound', async () => {
      const g = await game({ spawn: 4 })
      g.maps.cave.music = { soundId: 'pond' }
      g.play()
      g.news()
      await g.door('cave', 1)
      g.frame(60)
      expect(g.news()).toStrictEqual([])
    })

    await it('is the zone a save was made in', async () => {
      const g = await game()
      g.engine.setSaveStore(memorySaves())
      g.play()
      g.stand(4)
      g.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      g.engine.setRuntimeMode(false)
      g.news()
      expect(await g.engine.loadSlot('1')).toBe(null)
      g.frame(60)
      expect(g.news()).toStrictEqual(['pond, fade 0'])
    })

    await it('is the zone in the middle of a map without a spawn point, wherever the view is', async () => {
      const g = await game()
      g.maps.room.objectPlacements = []
      await g.engine.loadMap('room')
      g.scene().camera.pos.x = 0
      g.play(60)
      expect(g.news()).toStrictEqual(['pond, fade 0'])
    })

    await it('waits for the sounds to load, and is then the zone the hero stands in', async () => {
      const g = await game()
      g.slowDevice()
      g.play()
      g.stand(4)
      g.frame(60)
      expect(g.news()).toStrictEqual([])
      g.deviceReady()
      g.frame(60)
      expect(g.news()).toStrictEqual(['pond, fade 0'])
    })

    await it('is asked for in a pause too, once', async () => {
      const g = await game()
      g.play()
      g.news()
      g.engine.pauseRun()
      await g.door('room', 4)
      g.frame(60)
      expect(g.news()).toStrictEqual(['pond, fade 600'])
    })
  })

  await describe('the music as the hero walks', async () => {
    await it('changes when the hero has stayed in a zone, and back', async () => {
      const g = await game()
      g.play()
      g.news()
      g.stand(3)
      g.frame(ALMOST - 1)
      expect(g.news()).toStrictEqual([])
      g.frame(2)
      expect(g.news()).toStrictEqual(['pond, fade 600'])
      g.stand(2)
      g.frame(60)
      expect(g.news()).toStrictEqual(['song, fade 600'])
    })

    await it('stays as it is along a border, however long the hero walks there', async () => {
      const g = await game()
      g.play()
      g.news()
      for (let i = 0; i < 20; i++) {
        g.stand(3)
        g.frame(ALMOST - 1)
        g.stand(2)
        g.frame(ALMOST - 1)
      }
      g.frame(60)
      expect(g.news()).toStrictEqual([])
    })

    await it('waits no longer for each step inside a zone, and anew in a third place', async () => {
      const g = await game()
      g.maps.room.zones = [zone('pond', 2, 4, { soundId: 'pond' }), zone('reeds', 5, 5, { soundId: 'reeds' })]
      g.play()
      g.news()
      for (const tileX of [2, 3, 4]) {
        g.stand(tileX)
        g.frame(9)
      }
      g.frame(ALMOST - 30)
      expect(g.news()).toStrictEqual([])
      g.stand(5)
      g.frame(ALMOST - 1)
      expect(g.news()).toStrictEqual([])
      g.frame(2)
      expect(g.news()).toStrictEqual(['reeds, fade 600'])
    })

    await it('goes on between two zones with one sound, and only the volume changes', async () => {
      const g = await game({ spawn: 0 })
      const pond = { soundId: 'pond' }
      g.maps.room.zones = [zone('a', 0, 1, pond), zone('b', 2, 3, pond), zone('c', 4, 5, { ...pond, volume: 0.4 })]
      g.play()
      g.news()
      g.stand(2)
      g.frame(60)
      expect(g.news()).toStrictEqual([])
      g.stand(4)
      g.frame(60)
      expect(g.news()).toStrictEqual(['pond at 0.4, fade 600'])
    })

    await it('is the one of the map in a zone without music, or whose sound is gone', async () => {
      const g = await game()
      g.maps.room.zones = [zone('quiet', 2, 3), zone('gone', 4, 5, { soundId: 'gone' })]
      g.play()
      g.news()
      for (const tileX of [2, 4]) {
        g.stand(tileX)
        g.frame(60)
      }
      expect(g.news()).toStrictEqual([])
    })

    await it('ends outside of a zone when the sound of the map is gone', async () => {
      const g = await game({ spawn: 4 })
      g.maps.room.music = { soundId: 'gone' }
      g.play()
      g.news()
      g.stand(1)
      g.frame(60)
      expect(g.news()).toStrictEqual(['stop, fade 600'])
    })

    await it('changes in a zone somebody painted during the run, and not in one they deleted', async () => {
      const g = await game()
      g.play()
      g.news()
      const reeds = { name: 'Reeds', music: { soundId: 'reeds' } }
      g.engine.applyRemote({
        command: new EditZoneCommand({ zoneId: 'reeds', before: null, after: reeds }),
        direction: 'apply',
      })
      g.engine.applyRemote({
        command: new PaintZoneCommand({ zoneId: 'reeds', cells: columns(0, 0), previous: [] }),
        direction: 'apply',
      })
      g.stand(0)
      g.frame(60)
      expect(g.news()).toStrictEqual(['reeds, fade 600'])

      g.stand(3)
      g.frame(5)
      const { cells, ...before } = zone('pond', 3, 5, { soundId: 'pond' })
      const removed = { index: 0, cells }
      g.engine.applyRemote({
        command: new EditZoneCommand({ zoneId: 'pond', before, after: null, removed }),
        direction: 'apply',
      })
      g.frame(60)
      expect(g.news()).toStrictEqual(['song, fade 600'])
    })

    await it('does not wait on in a pause', async () => {
      const g = await game()
      g.play()
      g.news()
      g.stand(3)
      g.frame(20)
      g.engine.pauseRun()
      g.frame(100)
      expect(g.news()).toStrictEqual([])
      g.engine.resumeRun()
      g.frame(ALMOST - 21)
      expect(g.news()).toStrictEqual([])
      g.frame(2)
      expect(g.news()).toStrictEqual(['pond, fade 600'])
    })
  })

  await describe('the music where nobody plays', async () => {
    await it('is not there on the title page, and begins with the new game', async () => {
      const g = await game({ spawn: 4 })
      await g.engine.openGame()
      g.frame(60)
      expect(SessionState.get(g.scene(), TitleStateComponent) === null).toBe(false)
      expect(g.news()).toStrictEqual([])
      expect(await g.engine.newGame()).toBe(true)
      g.frame(60)
      expect(g.news()).toStrictEqual(['pond, fade 0'])
    })

    await it('does not come back once the game is over, and "Start from the beginning" begins with the right one', async () => {
      const g = await game()
      g.play()
      g.news()
      g.stand(3)
      g.frame(5)
      g.die()
      g.frame(100)
      expect(g.news()).toStrictEqual(['stop, fade 600'])
      g.engine.events.emit(EngineEvent.NEW_GAME_REQUESTED, { here: true })
      await settled()
      g.frame(60)
      expect(g.news()).toStrictEqual(['song, fade 0'])
    })

    await it('does not begin behind a door when the last hit fell on the way', async () => {
      const g = await game()
      g.play()
      g.news()
      const through = g.door('cave', 1)
      g.die()
      await through
      g.frame(60)
      expect(g.news()).toStrictEqual(['stop, fade 600'])
    })

    await it('is not asked for in the editor', async () => {
      const g = await game()
      g.play()
      g.stand(3)
      g.engine.setRuntimeMode(false)
      g.news()
      g.frame(100)
      expect(g.news()).toStrictEqual([])
    })
  })
}
