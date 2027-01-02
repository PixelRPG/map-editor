/** The widget half of `store-event-order.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type { ProjectStoreEvents } from '../services/project-store-events.ts'
import { openWindow } from './application-window.probe.ts'

/** What the window does when something in the game changed, by the part of it that does it. */
const DONE = {
  window: ['_emptyHand', '_refreshFirstSteps', '_sayWhatDidNotOpen', '_showPlayers'],
  _toasts: ['gameChanged', 'somethingChanged'],
  _systems: ['clear', 'refresh'],
  _worldAndMap: ['projectChanged'],
  _missingPictures: ['projectOpened'],
  'newThings.gateKey': ['forget'],
  _deletedPages: ['refresh'],
  _firstSteps: ['open', 'libraryChanged'],
  _library_view: ['setHiddenContent'],
  '_library_view.objectsView': ['refreshMarks'],
  _scene_editor_view: [
    'refreshRounds',
    'refreshThings',
    'refreshTilesets',
    'refreshTileCollision',
    'refreshTileWords',
    'refreshTerrains',
  ],
  _engine: [
    'projectChanged',
    'mapAirChanged',
    'mapSheetsChanged',
    'spriteSetsChanged',
    'pictureChanged',
    'refreshTileSolidsForSpriteSet',
  ],
  _mapPersistCtl: ['persistMap', 'markEdited'],
  _scenes: ['refreshAtlasPosition'],
  _mapLists: ['mapEdited'],
} as const

type Part = Record<string, unknown>

/** What a window with the map "room" open does for each event of the store, in turn. */
export function openRecorded() {
  const { window, internals } = openWindow()
  const own = internals as unknown as Part & {
    _projectStore: {
      _events: { emit<K extends keyof ProjectStoreEvents>(event: K, what: ProjectStoreEvents[K]): void }
    }
    _scenes: { _currentSceneId: string | null }
  }
  const sheet = { data: { sprites: [], terrains: [], spriteWidth: 16 } }
  const have = (part: object, name: string, value: unknown) =>
    Object.defineProperty(part, name, { configurable: true, value })
  have(own._projectStore, 'resource', { spriteSets: new Map([['grass', sheet]]) })
  have(own, '_loadedProject', {})
  have(own._engineCtl as object, 'engine', {})
  have(own._router as object, 'currentView', 'map')
  own._scenes._currentSceneId = 'room'

  let done: string[] = []
  const partAt = (path: string): Part => {
    if (path === 'window') return own
    if (path === '_engine') return (own._engineCtl as { engine: Part }).engine
    return path.split('.').reduce<Part>((part, name) => part[name] as Part, own)
  }
  for (const [path, names] of Object.entries(DONE)) {
    for (const name of names) {
      const words = `${path}.${name}`.replace(/(^|\.)_/g, '$1')
      have(partAt(path), name, () => void done.push(words))
    }
  }
  return {
    after<K extends keyof ProjectStoreEvents>(event: K, what: ProjectStoreEvents[K]): string[] {
      done = []
      own._projectStore._events.emit(event, what)
      return done
    },
    close: () => window.destroy(),
  }
}
