/** What is heard when a run begins and ends, with stand-ins for the engine and for all who hear of it. */

import Gio from '@girs/gio-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { OwnRun, type OwnRunHost } from './own-run.ts'

/** Everything that waits for the end of the turn is through. */
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function setUp({ isRestartRefused = false } = {}) {
  const log: string[] = []
  const hears = (...words: string[]) => Object.fromEntries(words.map((word) => [word, () => void log.push(word)]))
  const state = { place: 'here' as string | null, hasFriendsIn: false, isPaused: false, areToolsHere: false }
  let isAlive = false
  let shownMap = 'village'
  let chosen: readonly string[] = ['p-mayor']
  let gameChanged = () => {}
  const seats = [
    { playerId: 'p1', source: { kind: 'keys' } },
    { playerId: 'p2', source: { kind: 'pad' } },
  ]
  const engine = {
    get seats() {
      return isAlive ? seats : []
    },
    get currentMapId() {
      return shownMap
    },
    isWorldAlive: () => isAlive,
    areToolsHere: () => state.areToolsHere,
    buildInRun: (isBuilding: boolean) => {
      state.areToolsHere = isBuilding
      log.push(`tools ${isBuilding}`)
    },
    setSaveStore: () => {},
    setRuntimeMode: (isPlaying: boolean, how?: { company: readonly unknown[] }) => {
      isAlive = isPlaying
      log.push(`engine ${isPlaying}${how ? ` with ${how.company.length}` : ''}`)
    },
    restart: async () => {
      log.push('engine anew')
      isAlive = !isRestartRefused
      return !isRestartRefused
    },
    getSelectedPlacements: () => chosen,
    setSelectedPlacements: (ids: readonly string[]) => void log.push(`choose ${ids.join()}`),
    grab_focus: () => void log.push('keyboard to the game'),
    excalibur: {
      pauseRun: () => isAlive && !state.isPaused,
      resumeRun: () => isAlive && state.isPaused,
    },
  }
  const shown = { engine: engine as typeof engine | null }
  const host = {
    // Asked for its focus when what is being typed is to be stored.
    window: {
      get_root: () => {
        log.push('typing stored')
        return null
      },
    },
    store: {
      on: (event: string, heard: () => void) => {
        if (event === 'project-changed') gameChanged = heard
      },
    },
    toasts: {
      ...hears('dismissToasts', 'settle'),
      runEnded: () => log.push('held messages'),
      about: (_matter: unknown, say: () => void) => say(),
      showToast: () => log.push('said'),
    },
    places: { save: () => log.push('place saved'), keep: (mapId: string) => log.push(`keep the view of ${mapId}`) },
    playFromStart: { place: () => state.place, reachMap: async () => true },
    friends: {
      ...hears('sayWhoWaits'),
      saved: () => {},
      door: {
        get hasFriendsIn() {
          return state.hasFriendsIn
        },
        runBegan: () => log.push('door opens'),
        runEnded: () => log.push('door: run ended'),
      },
    },
    presence: hears('catchUp'),
    firstSteps: hears('runStarted'),
    bridges: { runBegan: () => log.push('bridges') },
    gameName: { runEnded: () => log.push('name of the game') },
    liveState: hears('start', 'stop'),
    liveRefresh: hears('afterTick'),
    sounds: hears('stopListening'),
    engine: () => shown.engine,
    mapView: () => ({
      setPlaying: (isPlaying: boolean) => log.push(`page ${isPlaying}`),
      setBuilding: (isBuilding: boolean, isRunOn: boolean) => log.push(`page builds ${isBuilding}, run ${isRunOn}`),
    }),
    view: () => 'map',
    takeUp: async (mapId: string) => void log.push(`take up ${mapId}`),
    saveEdits: () => log.push('edits saved'),
    dropNewDoor: () => log.push('door question gone'),
    placeChanged: () => log.push('place told'),
  }
  const run = new OwnRun(host as unknown as OwnRunHost)
  return {
    run,
    state,
    shown,
    group: new Gio.SimpleActionGroup(),
    openGame: () => gameChanged(),
    walkTo: (mapId: string) => {
      shownMap = mapId
      chosen = []
      return run.mapOpened()
    },
    /** What was heard since the last look. */
    heard: () => log.splice(0),
  }
}

function setUpWithActions(how?: Parameters<typeof setUp>[0]) {
  const game = setUp(how)
  game.run.install(game.group)
  return { ...game, act: (name: string) => game.group.activate_action(name, null) }
}

const BEGUN = ['stopListening', 'dismissToasts', 'runStarted', 'bridges', 'start', 'door opens', 'afterTick']
const ENDED = ['stop', 'door: run ended', 'held messages', 'sayWhoWaits', 'name of the game']
const PREPARED = ['edits saved', 'place saved']

export default async () => {
  await describe('OwnRun', async () => {
    await it('is no run as long as the window has no actions, and nothing can end it', () => {
      const { run, heard } = setUp()
      run.stop()
      run.leave()
      expect([run.isOn, run.actions, run.mapOpened()]).toStrictEqual([false, null, false])
      expect(heard()).toStrictEqual([])
    })

    await it('saves before the engine plays, and tells everybody after', () => {
      const { run, act, heard } = setUpWithActions()
      act('play')
      expect(run.isOn).toBe(true)
      expect(heard()).toStrictEqual([
        ...PREPARED,
        'door question gone',
        'typing stored',
        'engine true',
        'page true',
        ...BEGUN,
        'place told',
      ])
    })

    await it('tells the door before it is said who waits, and the friends at the end of the turn', async () => {
      const { run, act, heard } = setUpWithActions()
      act('play')
      heard()
      run.stop()
      expect(run.isOn).toBe(false)
      expect(heard()).toStrictEqual(['engine false', 'page false', ...ENDED, 'place told'])
      await nextTurn()
      expect(heard()).toStrictEqual(['keep the view of village', 'catchUp'])
    })

    await it('begins anew without an end: what the old run held back is said first', async () => {
      const { act, heard } = setUpWithActions()
      act('play')
      heard()
      act('restart')
      await nextTurn()
      const told = ['held messages', 'bridges', 'typing stored', 'engine anew', 'page true']
      expect(heard()).toStrictEqual([...PREPARED, ...told, ...BEGUN, 'place told'])
    })

    await it('is over when the engine cannot begin anew', async () => {
      const { run, act, heard } = setUpWithActions({ isRestartRefused: true })
      act('restart')
      await nextTurn()
      expect(run.isOn).toBe(false)
      expect(heard().includes('door opens')).toBe(false)
    })

    await it('gives the tools for the map behind the door, and the choice back on the map it began on', async () => {
      for (const [maps, last] of [
        [['inn'], ['keep the view of inn', 'take up inn', 'catchUp']],
        [
          ['inn', 'village'],
          ['keep the view of village', 'take up village', 'catchUp', 'choose p-mayor'],
        ],
      ] as const) {
        const { run, act, heard, walkTo } = setUpWithActions()
        act('play')
        expect(maps.map(walkTo).every(Boolean)).toBe(true)
        run.stop()
        heard()
        await nextTurn()
        expect(heard()).toStrictEqual([...last])
      }
    })

    await it('takes a map for an echo of the window when no run is on', () => {
      const { act, walkTo } = setUpWithActions()
      expect(walkTo('inn')).toBe(false)
      act('play')
      expect(walkTo('inn')).toBe(true)
    })

    await it('goes on for friends while the person here builds, until it is stopped for all', () => {
      const { run, state, act, heard } = setUpWithActions()
      act('play')
      state.hasFriendsIn = true
      heard()
      run.leave()
      expect([run.isOn, run.building.isOn, run.actions?.isPlayedHere()]).toStrictEqual([true, true, false])
      expect(heard()).toStrictEqual(['tools true', 'page builds true, run true', 'said', 'place told'])
      // A back does not end what is not played here.
      run.leave()
      expect(heard()).toStrictEqual([])
      act('stop-for-all')
      expect(run.isOn).toBe(false)
      expect(heard().includes('page builds false, run false')).toBe(true)
    })

    await it('gives the keyboard to the game when it pauses or goes on, and only then', () => {
      const { run, state, shown, act, heard } = setUpWithActions()
      expect(run.togglePause()).toBe(false)
      expect(heard()).toStrictEqual([])
      act('play')
      heard()
      expect(run.togglePause()).toBe(true)
      state.isPaused = true
      act('pause')
      expect(heard()).toStrictEqual(['keyboard to the game', 'keyboard to the game'])
      shown.engine = null
      expect(run.togglePause()).toBe(false)
    })

    await it('forgets who played when another game opens', () => {
      const { run, act, heard, openGame } = setUpWithActions()
      run.followGame()
      const playAsSeveral = () => {
        run.actions?.playAsSeveral.set_enabled(true)
        act('play-as-several')
        const how = heard().find((word) => word.startsWith('engine'))
        run.stop()
        heard()
        return how
      }
      expect([playAsSeveral(), playAsSeveral()]).toStrictEqual(['engine true with 0', 'engine true with 2'])
      openGame()
      expect(playAsSeveral()).toBe('engine true with 0')
    })
  })
}
