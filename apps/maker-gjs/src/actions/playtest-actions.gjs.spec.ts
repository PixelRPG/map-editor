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
  const group = new Gio.SimpleActionGroup()
  const context = {
    saveEdits: () => {},
    setRuntimeMode: (playing: boolean, asSeveral: boolean) =>
      void calls.push(playing ? (asSeveral ? 'run as several' : 'run') : 'stop'),
    playPlace: () => place,
    togglePause: () => {},
    setViewPlaying: (playing: boolean) => void calls.push(playing ? 'playing' : 'stopped'),
    reachStartMap: async () => {
      calls.push('reach')
      onMap = canReach
      return canReach
    },
    newGame: async (asSeveral: boolean) => {
      calls.push(asSeveral ? 'new as several' : 'new')
      return onMap
    },
  } satisfies PlaytestActionsContext
  const { play, playAsSeveral, begin } = installPlaytestActions(group, context)
  const start = async (action = 'play-from-start') => {
    group.activate_action(action, null)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  const setState = (on: boolean) => play.change_state(GLib.Variant.new_boolean(on))
  const forSeveral = () => playAsSeveral.set_enabled(true)
  return { calls, start, begin, setState, forSeveral, running: () => play.get_state()?.get_boolean() }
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
}
