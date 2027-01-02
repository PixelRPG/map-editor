import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import { until } from '@pixelrpg/engine/until'

import { MapVerbs, type MapVerbsHost } from './map-verbs.ts'

const VERBS = ['rename-map', 'duplicate-map', 'delete-map', 'start-map'] as const

/** A game that starts on the first of `ids`, with the verbs as the window has them. */
function setUp(ids: string[] = ['cave', 'room'], { isOpen = true } = {}) {
  const log: string[] = []
  const project = {}
  const state = { startId: ids[0], listsReady: () => {}, mayChange: true }
  const ready = new Promise<void>((resolve) => {
    state.listsReady = resolve
  })
  const store = {
    project: isOpen ? project : null,
    data: { spriteSets: [] },
    maps: {
      startMapId: () => state.startId,
      setStartMap: (id: string) => {
        state.startId = id
        return true
      },
      createMap: (name: string, size: object, layer: string, ground?: { spriteSetId: string }) => {
        log.push(`make ${name} ${Object.values(size).join('×')} ${layer} ${ground?.spriteSetId ?? 'empty'}`)
        return 'new'
      },
    },
    mapSheets: {
      attach: (mapId: string, ids: readonly string[]) => ids.length > 0 && log.push(`${mapId} gets ${ids.join()}`),
    },
  }
  const scenes = {
    selectedAtlasSceneId: null as string | null,
    currentSceneId: null,
    get scenes() {
      return ids.map((id) => ({ id, name: id }))
    },
    getScene: (id: string) => (ids.includes(id) ? { id, name: id } : null),
    open: (id: string) => void log.push(`open ${id}`),
  }
  const verbs = new MapVerbs({
    store,
    scenes,
    toasts: { showToast: (text: string) => void log.push(text) },
    lists: { ready },
    mayChangeMaps: () => state.mayChange || void log.push('not now') === null,
    atlas: () => ({ focusScene: (id: string) => void log.push(`show ${id}`) }),
  } as unknown as MapVerbsHost)
  const group = new Gio.SimpleActionGroup()
  verbs.install(group)
  return { verbs, group, log, state, enabled: () => VERBS.filter((name) => group.get_action_enabled(name)) }
}

export default async () => {
  await describe('MapVerbs', async () => {
    await it('offers only what can be done with the selected map', async () => {
      const { verbs, enabled } = setUp()
      expect(enabled()).toStrictEqual([])
      verbs.picked('room')
      expect(enabled()).toStrictEqual([...VERBS])
      // The game starts there already.
      verbs.picked('cave')
      expect(enabled()).toStrictEqual(['rename-map', 'duplicate-map', 'delete-map'])
      // Gone since it was selected.
      verbs.picked('hut')
      expect(enabled()).toStrictEqual([])
    })

    await it('keeps the last map', async () => {
      const { verbs, enabled } = setUp(['cave'])
      verbs.select('cave')
      expect(enabled()).toStrictEqual(['rename-map', 'duplicate-map'])
    })

    await it('starts the game on the selected map and says so', async () => {
      const { verbs, group, log, state } = setUp(['cave', '100%s $&'])
      verbs.picked('100%s $&')
      group.activate_action('start-map', null)
      expect(state.startId).toBe('100%s $&')
      expect(log).toStrictEqual(['The game now starts on “100%s $&”'])
    })

    await it('opens a new map once the lists know it, and as new only once', async () => {
      const { verbs, log, state } = setUp()
      await verbs.create({ name: 'Hut', size: { columns: 20, rows: 14 } } as Parameters<MapVerbs['create']>[0])
      expect(log).toStrictEqual(['make Hut 20×14 Ground empty'])
      state.listsReady()
      await until(() => log.length > 1)
      expect(log[1]).toBe('open new')
      expect([verbs.takeNew('new'), verbs.takeNew('new')]).toStrictEqual([true, false])
    })

    await it('gives the map every sheet the choice stands for', async () => {
      const { verbs, log } = setUp()
      const ground = { spriteSetId: 'own-drawings' }
      await verbs.create({ name: 'Hut', size: { columns: 20, rows: 14 }, ground, beside: ['own-pieces'] })
      expect(log).toStrictEqual(['make Hut 20×14 Ground own-drawings', 'new gets own-pieces'])
    })

    await it('leaves a new map to the door that asked for it', async () => {
      const { verbs, log, state } = setUp()
      const request = { name: 'Hut', size: { columns: 20, rows: 14 } } as Parameters<MapVerbs['create']>[0]
      const led: string[] = []
      await verbs.create(request, (id) => void led.push(id))
      state.listsReady()
      await until(() => led.length > 0)
      expect(led).toStrictEqual(['new'])
      expect(log.includes('open new')).toBe(false)
      expect(verbs.takeNew('new')).toBe(false)
    })

    await it('makes, copies and deletes no map while the maps are played', async () => {
      const { verbs, group, log, state } = setUp()
      state.mayChange = false
      verbs.picked('room')
      for (const name of ['new-map', 'duplicate-map', 'delete-map']) group.activate_action(name, null)
      group.activate_action('new-map-with', new GLib.Variant('(ssi)', ['Hut', 'forest', 0]))
      expect(log).toStrictEqual(['not now', 'not now', 'not now', 'not now'])
      // Nobody plays the map a game starts on by changing it.
      group.activate_action('start-map', null)
      expect(state.startId).toBe('room')
    })

    await it('asks for a game before it makes a map', async () => {
      const { group, log } = setUp([], { isOpen: false })
      group.activate_action('new-map', null)
      group.activate_action('new-map-with', new GLib.Variant('(ssi)', ['Hut', 'forest', 0]))
      expect(log).toStrictEqual(['Open a project first', 'Open a project first'])
    })
  })
}
