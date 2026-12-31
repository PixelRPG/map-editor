/**
 * "Play from the start" is offered on every page, but a game can only begin on
 * an open map. GJS-only: `Gio.SimpleActionGroup` needs the real gi stack.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'

import type { PlayPlace } from '../services/play-from-start.ts'
import { installPlaytestActions, type PlaytestActionsContext } from './playtest-actions.ts'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** A window on some page: there is nothing to begin a game on until a map was reached. */
function install(canReach: boolean, place: PlayPlace | null = null) {
  const calls: string[] = []
  let onMap = false
  /** As the engine has it: a run is on, and whether the tools are in it. Who is in is the door's to say. */
  const run = { isOn: false, isBuilt: false, friends: 0 }
  const group = new Gio.SimpleActionGroup()
  const context = {
    saveEdits: () => {},
    setRuntimeMode: (playing: boolean, asSeveral: boolean) => {
      Object.assign(run, { isOn: playing, isBuilt: false })
      // A run on the open map: that is one a new game can begin on.
      onMap ||= playing
      calls.push(playing ? (asSeveral ? 'run as several' : 'run') : 'stop')
    },
    friendsAreIn: () => run.friends > 0,
    isBuilding: () => run.isOn && run.isBuilt,
    setBuilding: (isBuilding: boolean) => {
      if (run.isOn) run.isBuilt = isBuilding
      calls.push(isBuilding ? 'tools' : 'no tools')
    },
    playPlace: () => place,
    togglePause: () => void calls.push('pause'),
    setViewPlaying: (playing: boolean) => void calls.push(playing ? 'playing' : 'stopped'),
    reachStartMap: async () => {
      calls.push('reach')
      onMap = canReach
      return canReach
    },
    newGame: async (asSeveral: boolean) => {
      calls.push(asSeveral ? 'new as several' : 'new')
      if (onMap) Object.assign(run, { isOn: true, isBuilt: false })
      return onMap
    },
  } satisfies PlaytestActionsContext
  const playtest = installPlaytestActions(group, context)
  const { play, playAsSeveral, begin } = playtest
  /** So many are in from other devices. */
  const friends = (count: number) => {
    run.friends = count
    playtest.friendsChanged()
  }
  const canStopForAll = () => group.get_action_enabled('stop-for-all')
  const start = async (action = 'play-from-start') => {
    group.activate_action(action, null)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const setState = (on: boolean) => play.change_state(GLib.Variant.new_boolean(on))
  const forSeveral = () => playAsSeveral.set_enabled(true)
  const running = () => play.get_state()?.get_boolean()
  return { calls, start, begin, setState, forSeveral, running, playtest, friends, canStopForAll }
}

export default async () => {
  await describe('win.play-from-start', async () => {
    if (!isGjs) return

    await it('goes to the start map first, then begins', async () => {
      const window = install(true)
      await window.start()
      expect(window.calls).toStrictEqual(['reach', 'new', 'playing'])
      expect(window.running()).toBe(true)
    })

    await it('begins nothing where no map can be reached', async () => {
      const window = install(false)
      await window.start()
      expect(window.calls).toStrictEqual(['reach'])
      expect(window.running()).toBe(false)
    })
  })

  await describe('a run that begins in another way', async () => {
    if (!isGjs) return

    await it('is one like any other, and none when it did not begin', async () => {
      const window = install(true, 'here')
      expect(await window.begin(async () => window.calls.push('from a save') > 0)).toBe(true)
      expect([window.calls, window.running()]).toStrictEqual([['from a save', 'playing'], true])
      await window.start('play')
      window.calls.length = 0
      expect(await window.begin(async () => false)).toBe(false)
      expect([window.calls, window.running()]).toStrictEqual([['stop', 'stopped'], false])
    })
  })

  await describe('win.play-as-several', async () => {
    if (!isGjs) return

    await it('is there only once the game is for several', async () => {
      const window = install(true, 'here')
      await window.start('play-as-several')
      expect(window.calls).toStrictEqual([])
    })

    await it('begins on the open map, elsewhere from the start', async () => {
      const onMap = install(true, 'here')
      onMap.forSeveral()
      await onMap.start('play-as-several')
      expect([onMap.calls, onMap.running()]).toStrictEqual([['run as several', 'playing'], true])
      const elsewhere = install(true, 'from-start')
      elsewhere.forSeveral()
      await elsewhere.start('play-as-several')
      expect([elsewhere.calls, elsewhere.running()]).toStrictEqual([['reach', 'new as several', 'playing'], true])
    })

    await it('begins a run that is on anew', async () => {
      const window = install(true, 'here')
      window.forSeveral()
      await window.start('play')
      await window.start('play-as-several')
      expect(window.calls.slice(2)).toStrictEqual(['reach', 'new as several', 'playing'])
    })

    await it('leaves the plain Play to one player', async () => {
      const window = install(true, 'here')
      window.forSeveral()
      await window.start('play-as-several')
      await window.start('play')
      await window.start('play')
      expect(window.calls.filter((call) => call.startsWith('run'))).toStrictEqual(['run as several', 'run'])
    })
  })

  await describe('win.play, whose key works on every page', async () => {
    if (!isGjs) return

    await it('switches the run on the open map on and off', async () => {
      const window = install(true, 'here')
      await window.start('play')
      expect([window.calls, window.running()]).toStrictEqual([['run', 'playing'], true])
      await window.start('play')
      expect([window.calls.slice(2), window.running()]).toStrictEqual([['stop', 'stopped'], false])
    })

    await it('plays from the start on a page that offers that', async () => {
      const window = install(true, 'from-start')
      await window.start('play')
      expect([window.calls, window.running()]).toStrictEqual([['reach', 'new', 'playing'], true])
      // Now a run is on, so the same key stops it.
      await window.start('play')
      expect(window.running()).toBe(false)
    })

    await it('does nothing where there is nothing to play, asked by the key or from outside', async () => {
      const window = install(true)
      await window.start('play')
      window.setState(true)
      expect([window.calls, window.running()]).toStrictEqual([[], false])
    })
  })

  await describe('Stop in a run with friends from other devices in it', async () => {
    if (!isGjs) return

    /** A run on the open map with one friend in it, and nothing said so far. */
    const withFriend = async () => {
      const window = install(true, 'here')
      await window.start('play')
      window.friends(1)
      window.calls.length = 0
      return window
    }

    await it('brings the tools and ends nothing, and Play puts them away again', async () => {
      const window = await withFriend()
      await window.start('play')
      expect([window.calls, window.running(), window.playtest.isPlayedHere()]).toStrictEqual([['tools'], true, false])
      await window.start('play')
      expect([window.calls, window.running(), window.playtest.isPlayedHere()]).toStrictEqual([
        ['tools', 'no tools'],
        true,
        true,
      ])
    })

    await it('ends the run for everybody by the action for it, which is there only while one builds in it', async () => {
      const window = await withFriend()
      expect(window.canStopForAll()).toBe(false)
      await window.start('play')
      expect(window.canStopForAll()).toBe(true)
      await window.start('stop-for-all')
      // The tools are not taken away, they are the editor's: only what said that a run is on goes.
      expect([window.calls, window.running(), window.canStopForAll()]).toStrictEqual([
        ['tools', 'stop', 'no tools', 'stopped'],
        false,
        false,
      ])
    })

    await it('ends a run that is built in when the last friend left, and leaves one that is played alone', async () => {
      const window = await withFriend()
      window.friends(0)
      expect([window.calls, window.running()]).toStrictEqual([[], true])
      window.friends(2)
      await window.start('play')
      window.friends(1)
      expect(window.running()).toBe(true)
      window.friends(0)
      expect([window.calls, window.running()]).toStrictEqual([['tools', 'stop', 'no tools', 'stopped'], false])
    })

    await it('means the same by a key or the menu of the game, and nothing for whoever builds already', async () => {
      const window = await withFriend()
      window.playtest.leaveRun()
      expect(window.calls).toStrictEqual(['tools'])
      window.playtest.leaveRun()
      await window.start('pause')
      expect([window.calls, window.running()]).toStrictEqual([['tools'], true])
      await window.start('play')
      await window.start('pause')
      expect(window.calls).toStrictEqual(['tools', 'no tools', 'pause'])
    })

    await it('ends a run alone as it always did', async () => {
      const window = install(true, 'here')
      await window.start('play')
      window.playtest.leaveRun()
      expect([window.calls, window.running()]).toStrictEqual([['run', 'playing', 'stop', 'stopped'], false])
    })

    await it('gives whoever builds a hero again in a new game', async () => {
      const window = await withFriend()
      await window.start('play')
      await window.start('restart')
      expect([window.calls, window.playtest.isPlayedHere()]).toStrictEqual([
        ['tools', 'no tools', 'new', 'playing'],
        true,
      ])
    })
  })
}
