/** The widget half of `lists-when-seen.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Gtk from '@girs/gtk-4.0'
import { createEntityUpsertOp, type EntityDefinition, GameProjectFormat, PlaceObjectCommand } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'

import { mapIsUp, openGame } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

const VILLAGE = 'village'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _library_view: {
    readonly objectsView: { readonly _detail: (Gtk.Widget & { readonly _editor: Offering }) | null }
    readonly castView: { readonly _detail: (Gtk.Widget & { readonly _advancedEditor: Offering }) | null }
  }
  readonly _scene_editor_view: Gtk.Widget & {
    readonly _pages: { readonly selected: Gtk.Widget & { readonly _editor: Offering } }
  }
}

/** Every call of `name` on `owner` is counted in `counts` under `word`, until the answer is called. */
function countCalls(owner: object, name: string, word: string, counts: Record<string, number>): () => void {
  const own = Object.getOwnPropertyDescriptor(owner, name)
  const real = (owner as Record<string, (...args: unknown[]) => unknown>)[name]
  counts[word] = 0
  const value = function (this: unknown, ...args: unknown[]) {
    counts[word]++
    return real.apply(this, args)
  }
  Object.defineProperty(owner, name, { configurable: true, writable: true, value })
  return () => {
    Reflect.deleteProperty(owner, name)
    if (own) Object.defineProperty(owner, name, own)
  }
}

/** A part that holds the lists an action of it offers. */
type Offering = { _refOptions: { placements?: { label: string; value: string }[] } }

/** The example with its village on the screen. */
export async function openVillage() {
  const { parts, act, close } = await openGame()
  const store = parts._projectStore
  const { _engineCtl, _library_view, _scene_editor_view } = parts as unknown as Parts
  const { objectsView, castView } = _library_view
  act('open-scene-by-id', VILLAGE)
  await mapIsUp(parts, VILLAGE)
  const { selected } = _scene_editor_view._pages
  const pages = {
    things: {
      open: () => act('open-object', 'barrel'),
      part: () => objectsView._detail,
      editor: () => objectsView._detail?._editor,
    },
    people: {
      open: () => act('open-character', 'granny'),
      part: () => castView._detail,
      editor: () => castView._detail?._advancedEditor,
    },
    map: {
      async open() {
        act('open-scene-by-id', VILLAGE)
        await until(() => _scene_editor_view.get_mapped())
        // It is loaded anew, and takes no edit before.
        await mapIsUp(parts, VILLAGE)
        act('select-placement', 'p-mayor')
      },
      part: () => selected,
      editor: () => selected._editor,
    },
  }
  type Page = keyof typeof pages
  const show = async (name: Page) => {
    await pages[name].open()
    // The page before goes out slowly, and is on the screen for as long.
    const isAlone = () => Object.entries(pages).every(([one, { part }]) => part()?.get_mapped() === (one === name))
    await until(isAlone)
    if (!isAlone()) throw new Error(`The page ${name} is not alone on the screen`)
  }
  const granny = (): EntityDefinition => {
    const found = store.findEntity('granny')
    if (!found) throw new Error('nobody is called granny')
    return found
  }
  return {
    store,
    close,
    show,
    entities: () => store.entities().length,
    /** What `run` makes the app do, before it returns. */
    counted(run: () => void) {
      const counts: Record<string, number> = {}
      const { io } = store as unknown as { io: object }
      const stops = [
        countCalls(io, 'writeText', 'writes', counts),
        countCalls(GameProjectFormat, 'entityError', 'checks', counts),
        countCalls(GameProjectFormat, 'ownError', 'more checks', counts),
        countCalls(GameProjectFormat, 'unlistedLocales', 'warnings', counts),
        countCalls(store, 'refOptions', 'lists of the Library', counts),
        countCalls(objectsView, 'askTemplates', 'templates', counts),
        countCalls(_scene_editor_view, '_pushRefOptions', 'lists of the map', counts),
      ]
      run()
      for (const stop of stops) stop()
      return counts
    },
    /** One ordinary value of somebody who stands in the village. */
    setSpeed(tilesPerSec: number, source: 'cast' | 'objects' = 'cast') {
      const now = granny()
      const others = now.components.filter(({ type }) => type !== 'movement')
      store.upsertEntity({ ...now, components: [...others, { type: 'movement', tilesPerSec }] }, source)
    },
    /** As it comes from a friend. */
    friendRenames(id: string, name: string) {
      const before = store.findEntity(id)
      if (!before) throw new Error(`nobody is called ${id}`)
      store.applyRemoteProjectOp(
        createEntityUpsertOp({ peerId: 'mia', seq: 1, entity: { ...before, name }, before }),
        'mia',
      )
    },
    place: (id: string) =>
      _engineCtl.engine?.excalibur?.executeCommand(
        new PlaceObjectCommand({ placement: { id, defId: 'barrel', layerId: 'layer_things', tileX: 2, tileY: 2 } }),
      ),
    undo: () => act('undo'),
    /** Who the lists of an action on the open page offer. */
    async offers(name: Page): Promise<string[]> {
      await show(name)
      const { placements = [] } = pages[name].editor()?._refOptions ?? {}
      return placements.map(({ value, label }) => `${value} ${label}`)
    },
  }
}
