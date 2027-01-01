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
  /** What is known of the run below another page: `null` while the map is in front, else whether its map is still there. */
  const behind = { map: null as boolean | null }
  /** As the engine has it: a run is on, and whether the tools are in it. Who is in is the door's to say. */
  const run = { isOn: false, isBuilt: false, isHeld: false, isOver: false, friends: 0, showsBeginning: false }
  const group = new Gio.SimpleActionGroup()
  const context = {
    saveEdits: () => {},
    setRuntimeMode: (playing: boolean, asSeveral: boolean) => {
      Object.assign(run, { isOn: playing, isBuilt: false, isHeld: false })
      // A run on the open map: that is one a new game can begin on.
      onMap ||= playing
      calls.push(playing ? (asSeveral ? 'run as several' : 'run') : 'stop')
    },
    friendsAreIn: () => run.friends > 0,
    isBuilding: () => run.isOn && run.isBuilt,
    isRunOver: () => run.isOver,
    changeHands: (isBuilding: boolean) => {
      Object.assign(run, { isBuilt: isBuilding, isHeld: false })
      calls.push(isBuilding ? 'tools' : 'no tools')
    },
    letFriendsWait: () => {
      calls.push('friends wait')
      friends(0)
    },
    friendsChanged: () => void calls.push('friends changed'),
    isWorldHeld: () => run.isHeld,
    holdWorld: (isHeld: boolean) => {
      run.isHeld = isHeld
      calls.push(isHeld ? 'hold' : 'let go')
    },
    showBeginning: (isShown: boolean) => {
      run.showsBeginning = isShown
    },
    playPlace: () => place,
    backToRun: () => {
      if (behind.map === null) return null
      calls.push('back to the run')
      return Promise.resolve(behind.map)
    },
    togglePause: () => void calls.push('pause'),
    setViewPlaying: (playing: boolean) => void calls.push(playing ? 'playing' : 'stopped'),
    reachStartMap: async () => {
      calls.push('reach')
      onMap = canReach
      return canReach
    },
    newGame: async (asSeveral: boolean) => {
      calls.push(asSeveral ? 'new as several' : 'new')
      if (onMap) Object.assign(run, { isOn: true, isBuilt: false, isHeld: false })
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
  const canHold = () => group.get_action_enabled('hold-world')
  const isHeldShown = () => group.get_action_state('hold-world')?.get_boolean()
  const start = async (action = 'play-from-start') => {
    group.activate_action(action, null)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const setState = (on: boolean) => play.change_state(GLib.Variant.new_boolean(on))
  const forSeveral = () => playAsSeveral.set_enabled(true)
  const running = () => play.get_state()?.get_boolean()
  return {
    calls,
    run,
    behind,
    start,
    begin,
    setState,
    forSeveral,
    running,
    playtest,
    friends,
    canStopForAll,
    canHold,
    isHeldShown,
    group,
  }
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
      window.setState(false)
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
      window.setState(false)
      await window.start('play')
      expect(window.calls.filter((call) => call.startsWith('run'))).toStrictEqual(['run as several', 'run'])
    })
  })

  await describe('win.play, whose key works on every page', async () => {
    if (!isGjs) return

    await it('begins a run on the open map, then changes between the game and the tools in it', async () => {
      const window = install(true, 'here')
      await window.start('play')
      expect([window.calls, window.running(), window.playtest.isPlayedHere()]).toStrictEqual([
        ['run', 'playing'],
        true,
        true,
      ])
      await window.start('play')
      expect([window.calls.slice(2), window.running(), window.playtest.isPlayedHere()]).toStrictEqual([
        ['tools'],
        true,
        false,
      ])
      await window.start('play')
      expect([window.calls.slice(3), window.playtest.isPlayedHere()]).toStrictEqual([['no tools'], true])
    })

    await it('ends a game that has come to its end', async () => {
      const window = install(true, 'here')
      await window.start('play')
      window.run.isOver = true
      await window.start('play')
      expect([window.calls.slice(2), window.running()]).toStrictEqual([['stop', 'stopped'], false])
    })

    await it('leads from another page back into the world that goes on, and begins anew where its map is gone', async () => {
      for (const [isThere, calls] of [
        [true, ['back to the run', 'no tools']],
        [false, ['back to the run', 'reach', 'new', 'playing']],
      ] as const) {
        const window = install(true, 'here')
        await window.start('play')
        await window.start('play')
        window.calls.length = 0
        window.behind.map = isThere
        await window.start('play')
        expect([window.calls, window.playtest.isPlayedHere()]).toStrictEqual([[...calls], true])
      }
    })

    await it('plays from the start on a page that offers that', async () => {
      const window = install(true, 'from-start')
      await window.start('play')
      expect([window.calls, window.running()]).toStrictEqual([['reach', 'new', 'playing'], true])
      // Now a run is on, so the same key brings the tools.
      await window.start('play')
      expect([window.running(), window.playtest.isPlayedHere()]).toStrictEqual([true, false])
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

    await it('lets the friends wait by the action for it, which is there only while one builds in it', async () => {
      const window = await withFriend()
      expect(window.canStopForAll()).toBe(false)
      await window.start('play')
      expect(window.canStopForAll()).toBe(true)
      await window.start('stop-for-all')
      expect([window.calls, window.running(), window.canStopForAll(), window.canHold()]).toStrictEqual([
        ['tools', 'friends wait', 'friends changed'],
        true,
        false,
        true,
      ])
    })

    await it('is for the builder alone when the last friend left, and says nothing in a run that is played', async () => {
      const window = await withFriend()
      window.friends(0)
      expect([window.calls, window.running()]).toStrictEqual([[], true])
      window.friends(2)
      await window.start('play')
      window.friends(1)
      expect([window.canStopForAll(), window.canHold()]).toStrictEqual([true, false])
      window.friends(0)
      expect([window.calls, window.running()]).toStrictEqual([['tools', 'friends changed', 'friends changed'], true])
      expect([window.canStopForAll(), window.canHold()]).toStrictEqual([false, true])
    })

    await it('means the same by a key or the menu of the game, and nothing for whoever builds already', async () => {
      const window = await withFriend()
      window.playtest.leaveRun()
      expect(window.calls).toStrictEqual(['tools'])
      window.playtest.leaveRun()
      expect([window.calls, window.running()]).toStrictEqual([['tools'], true])
    })

    await it('gives whoever builds a hero again in a new game', async () => {
      const window = await withFriend()
      await window.start('play')
      await window.start('restart')
      expect([window.calls, window.playtest.isPlayedHere()]).toStrictEqual([['tools', 'new', 'playing'], true])
    })
  })

  await describe('win.hold-world', async () => {
    if (!isGjs) return

    await it('holds the world for somebody who builds alone in it, and lets it go on', async () => {
      const window = install(true, 'here')
      await window.start('hold-world')
      await window.start('play')
      expect([window.calls, window.canHold(), window.playtest.toggleHold()]).toStrictEqual([
        ['run', 'playing'],
        false,
        false,
      ])
      await window.start('play')
      await window.start('hold-world')
      expect([window.calls.slice(2), window.isHeldShown()]).toStrictEqual([['tools', 'hold'], true])
      expect(window.playtest.toggleHold()).toBe(true)
      expect([window.calls.slice(4), window.isHeldShown()]).toStrictEqual([['let go'], false])
    })

    await it('is let go by Play', async () => {
      const window = install(true, 'here')
      await window.start('play')
      await window.start('play')
      await window.start('hold-world')
      await window.start('play')
      expect([window.isHeldShown(), window.canHold()]).toStrictEqual([false, false])
    })
  })

  await describe('win.show-beginning', async () => {
    if (!isGjs) return

    await it('is there only while one builds in a run, alone or with friends, and goes back with Play', async () => {
      const { group, run, start, friends } = install(true, 'here')
      const shown = () => [
        group.get_action_enabled('show-beginning'),
        group.get_action_state('show-beginning')?.get_boolean(),
        run.showsBeginning,
      ]
      expect(shown()[0]).toBe(false)
      await start('play')
      expect(shown()).toStrictEqual([false, false, false])
      await start('play')
      await start('show-beginning')
      expect(shown()).toStrictEqual([true, true, true])
      friends(1)
      friends(0)
      await start('hold-world')
      expect(shown()).toStrictEqual([true, true, true])
      await start('play')
      await start('play')
      expect(shown()).toStrictEqual([true, false, false])
    })
  })
}
