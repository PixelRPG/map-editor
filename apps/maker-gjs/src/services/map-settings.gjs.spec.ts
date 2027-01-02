import { describe, expect, it } from '@gjsify/unit'

import { MapSettings, type MapSettingsHost } from './map-settings.ts'
import type { UndoOffer } from './undo-toasts.ts'

const NO_LOSS = { things: 0, tiles: 0, zones: 0 }
const WIDER = { left: 0, right: 2, top: 0, bottom: 0 }

function setUp({ open = 'cave' as string | null, takesSize = true } = {}) {
  const said: { text: string; offer?: UndoOffer }[] = []
  const names: string[] = []
  const rows: string[] = []
  const heard = new Map<string, (event: { mapId: string }) => void>()
  const state = {
    isRunning: false,
    /** With friends who play on. */
    isBuilding: false,
    isUndone: false,
    music: { soundId: 'rain', volume: 0.5 } as object | null,
    mood: null as string | null,
  }
  const mapData = {
    id: 'cave',
    name: 'Cave',
    columns: 4,
    rows: 3,
    tileWidth: 16,
    tileHeight: 16,
    layers: [],
    objectPlacements: [],
    spriteSets: [],
  }
  const store = {
    data: { gameSystems: { atmosphere: true }, entityLibrary: [] },
    resource: {
      maps: new Map([['cave', { mapData, syncShadowToMapData: () => {}, getAllSpriteSetResources: () => [] }]]),
    },
    on: (event: string, listener: (event: { mapId: string }) => void) => heard.set(event, listener),
    mapDatas: () => [mapData],
    soundOptions: () => ({ sounds: [{ value: 'rain', label: 'Rain', kind: 'music' }] }),
    maps: {
      stepOnOpenMap: () => ({}),
      mapMusic: () => state.music,
      setMapMusic: (_id: string, music: object | null) => {
        state.music = music
        return true
      },
      mapMood: () => state.mood,
      setMapMood: (_id: string, mood: string | null) => {
        const isNew = state.mood !== mood
        state.mood = mood
        return isNew
      },
    },
    setGameSystemEnabled: () => {},
    setGameSystems: () => {},
    resizeMap: () => (takesSize ? {} : null),
    undoStep: () => {
      state.isUndone = true
      return true
    },
    isNewestStep: () => true,
  }
  const waitsForTools = () => {
    const isPlayed = state.isRunning && !state.isBuilding
    if (isPlayed) said.push({ text: 'Stop the game first.' })
    return isPlayed
  }
  const settings = new MapSettings({
    store,
    scenes: { currentSceneId: open, scenes: [] },
    toasts: {
      showToast: (text: string) => void said.push({ text }),
      showUndoToast: (text: string, offer: UndoOffer) => void said.push({ text, offer }),
    },
    atlas: () => ({ refreshMusic: () => void rows.push('music'), refreshMood: () => void rows.push('mood') }),
    mapView: () => ({
      setMusicName: (name: string) => void names.push(name),
      setMoodName: () => {},
      syncZoneDialog: () => {},
    }),
    finishStroke: () => {},
    newThings: () => ({ reportSystemTurnedOn: (label: string) => void said.push({ text: `New: ${label}` }) }),
    run: () => ({
      waitsForTools,
      building: { who: state.isRunning && state.isBuilding ? 'with-friends' : null },
    }),
  } as unknown as MapSettingsHost)
  settings.start()
  return { settings, said, names, rows, heard, state, store }
}

export default async () => {
  await describe('MapSettings', async () => {
    await it('changes the music, keeps how loud it is, and takes it back', async () => {
      const { settings, said, state } = setUp()
      settings.chooseMusic('cave', 'wind')
      expect(state.music).toStrictEqual({ soundId: 'wind', volume: 0.5 })
      said[0].offer?.undo()
      expect(state.music).toStrictEqual({ soundId: 'rain', volume: 0.5 })
      settings.chooseMusic('cave', '')
      expect(state.music).toBe(null)
    })

    await it('says that a mood is only seen in the game, but not of full light', async () => {
      const { settings, said } = setUp()
      settings.chooseMood('cave', 'night')
      settings.chooseMood('cave', 'clear')
      settings.chooseMood('cave', 'clear')
      expect(said.length).toBe(2)
      expect(said[0].text).toContain('Here it stays bright.')
      expect(said[1].text).toBe('Mood changed')
    })

    await it('says the music of the open map again when the store changed it', async () => {
      const { names, heard } = setUp()
      heard.get('map-music-changed')?.({ mapId: 'cave' })
      expect(names).toStrictEqual(['Rain'])
      const closed = setUp({ open: null })
      closed.heard.get('map-music-changed')?.({ mapId: 'cave' })
      expect(closed.names).toStrictEqual([])
    })

    await it('lays another ground, and takes it back once nobody plays', async () => {
      const { settings, said, state } = setUp()
      state.isRunning = true
      settings.layGround('cave', { spriteSetId: 'a', spriteId: 1 })
      state.isRunning = false
      settings.layGround('cave', { spriteSetId: 'a', spriteId: 1 })
      expect(said.map(({ text }) => text)).toStrictEqual(['Stop the game first.', 'New ground'])
      said[1].offer?.undo()
      expect(state.isUndone).toBe(true)
    })

    await it('changes the size, and does not take it back while somebody plays here', async () => {
      const { settings, said, state } = setUp()
      settings.resize('cave', { change: WIDER, loss: NO_LOSS })
      expect(said[0].text).toBe('The map now has 6 × 3 tiles')
      state.isRunning = true
      said[0].offer?.undo()
      settings.resize('cave', { change: WIDER, loss: NO_LOSS })
      expect([said.slice(1).map(({ text }) => text), state.isUndone]).toStrictEqual([
        ['Stop the game first.', 'Stop the game first.'],
        false,
      ])
      state.isRunning = false
      said[0].offer?.undo()
      expect(state.isUndone).toBe(true)
    })

    await it('keeps the music and the mood of a map somebody plays on, and the rows say so again', async () => {
      const { settings, said, rows, state } = setUp()
      state.isRunning = true
      settings.chooseMusic('cave', 'wind')
      settings.chooseMood('cave', 'night')
      expect([state.music, state.mood]).toStrictEqual([{ soundId: 'rain', volume: 0.5 }, null])
      expect(said.map(({ text }) => text)).toStrictEqual(['Stop the game first.', 'Stop the game first.'])
      expect(rows).toStrictEqual(['music', 'mood'])
    })

    await it('changes all of it for friends who play on, and says when they see no mood yet', async () => {
      const { settings, said, state, store } = setUp()
      Object.assign(state, { isRunning: true, isBuilding: true })
      const moodsAre = (enabled: boolean) => Object.assign(store.data.gameSystems, { atmosphere: { enabled } })
      moodsAre(true)
      settings.chooseMusic('cave', 'wind')
      settings.chooseMood('cave', 'night')
      settings.layGround('cave', { spriteSetId: 'a', spriteId: 1 })
      settings.resize('cave', { change: WIDER, loss: NO_LOSS })
      expect([state.music, state.mood]).toStrictEqual([{ soundId: 'wind', volume: 0.5 }, 'night'])
      // The first mood of a game switches moods on, which waits for the next run.
      moodsAre(false)
      settings.chooseMood('cave', 'evening')
      expect(said.map(({ text }) => text)).toStrictEqual([
        'Music changed',
        'You see “Night” when you play. Here it stays bright.',
        'New ground',
        'The map now has 6 × 3 tiles',
        'Your friends will see “Evening” in the next game.',
      ])
    })

    await it('switches moods on with the first one of an area, and says when friends see none yet', async () => {
      const { settings, said, state, store } = setUp()
      Object.assign(store.data.gameSystems, { atmosphere: { enabled: false } })
      settings.zoneMoodChosen('night')
      Object.assign(state, { isRunning: true, isBuilding: true })
      settings.zoneMoodChosen('night')
      Object.assign(store.data.gameSystems, { atmosphere: { enabled: true } })
      settings.zoneMoodChosen('night')
      expect(said.map(({ text }) => text)).toStrictEqual([
        'New: Mood',
        'Your friends will see “Night” in the next game.',
      ])
    })

    await it('says so when the size stayed as it was', async () => {
      const { settings, said } = setUp({ takesSize: false })
      settings.resize('cave', { change: WIDER, loss: NO_LOSS })
      expect(said.map(({ text }) => text)).toStrictEqual(['The size stayed as it was.'])
    })
  })
}
