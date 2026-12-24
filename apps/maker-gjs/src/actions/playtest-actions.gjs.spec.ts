/**
 * "Play from the start" is offered on every page, but a game can only begin on
 * an open map. GJS-only: `Gio.SimpleActionGroup` needs the real gi stack.
 */

import Gio from '@girs/gio-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { installPlaytestActions, type PlaytestActionsContext } from './playtest-actions.ts'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** A window on some page: there is nothing to begin a game on until a map was reached. */
function install(canReach: boolean) {
  const calls: string[] = []
  let onMap = false
  const group = new Gio.SimpleActionGroup()
  const context = {
    saveEdits: () => {},
    setRuntimeMode: () => {},
    togglePause: () => {},
    setViewPlaying: (playing: boolean) => void calls.push(playing ? 'playing' : 'stopped'),
    reachStartMap: async () => {
      calls.push('reach')
      onMap = canReach
      return canReach
    },
    newGame: async () => {
      calls.push('new')
      return onMap
    },
  } satisfies PlaytestActionsContext
  const { play } = installPlaytestActions(group, context)
  const start = async () => {
    group.activate_action('play-from-start', null)
    for (let i = 0; i < 10; i++) await Promise.resolve()
  }
  return { calls, start, running: () => play.get_state()?.get_boolean() }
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
}
