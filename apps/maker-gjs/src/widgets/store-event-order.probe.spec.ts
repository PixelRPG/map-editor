/**
 * In which order the window does what follows from a change of the game: the
 * handlers of the store run as they were connected, so a part of them that
 * moves can change it without a word. Needs GTK and a display.
 */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

/** What an Undo in a message would write over, and the message with it. */
const SOMETHING_CHANGED = ['worldAndMap.projectChanged', 'toasts.somethingChanged', 'systems.refresh']

export default async () => {
  await describe('what the window does when the game changed', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    const probe = display?.hasDisplay() ? await import('./store-event-order.probe.ts') : null
    if (!probe) {
      await it.skip('needs GJS + a display: the window and its store')
      return
    }
    const window = probe.openRecorded()

    await it('takes away what was said of the last game before it says anything of the new one', async () => {
      expect(window.after('project-changed', null)).toStrictEqual([
        'firstSteps.open',
        'library_view.setHiddenContent',
        'toasts.gameChanged',
        'systems.clear',
        'missingPictures.projectOpened',
        'window.sayWhatDidNotOpen',
        'newThings.gateKey.forget',
        'window.showPlayers',
        'deletedPages.refresh',
      ])
    })

    await it('gives the open map its sheets before the hand and the lists look at them', async () => {
      expect(window.after('sprite-sets-changed', { spriteSetId: 'grass' })).toStrictEqual([
        'engine.spriteSetsChanged',
        'window.emptyHand',
        'scene_editor_view.refreshTilesets',
        ...SOMETHING_CHANGED,
        'deletedPages.refresh',
      ])
      expect(window.after('picture-changed', { spriteSetId: 'grass' })).toStrictEqual([
        'engine.pictureChanged',
        'worldAndMap.projectChanged',
      ])
      expect(window.after('terrains-changed', { spriteSetId: 'grass' })).toStrictEqual([
        'window.emptyHand',
        'scene_editor_view.refreshTerrains',
      ])
    })

    await it('changes the walls of the open map, then what shows them', async () => {
      expect(window.after('tile-properties-changed', { spriteSetId: 'grass' })).toStrictEqual([
        ...SOMETHING_CHANGED,
        'engine.refreshTileSolidsForSpriteSet',
        'scene_editor_view.refreshTileCollision',
        'scene_editor_view.refreshTileWords',
      ])
    })

    await it('empties the hand before the things of the map are listed anew', async () => {
      expect(window.after('entity-library-changed', { source: 'remote' })).toStrictEqual([
        'scene_editor_view.refreshRounds',
        'window.emptyHand',
        'firstSteps.libraryChanged',
        'scene_editor_view.refreshThings',
        'window.refreshFirstSteps',
        'engine.projectChanged',
        ...SOMETHING_CHANGED,
        'library_view.setHiddenContent',
      ])
    })

    await it('follows the parts of the game and its maps', async () => {
      expect(window.after('game-systems-changed', undefined)).toStrictEqual([
        'engine.projectChanged',
        ...SOMETHING_CHANGED,
        'window.showPlayers',
      ])
      expect([
        window.after('tasks-changed', undefined)[0],
        window.after('languages-changed', undefined)[0],
        window.after('sounds-changed', undefined)[0],
      ]).toStrictEqual(['engine.projectChanged', 'engine.projectChanged', 'engine.projectChanged'])
      expect(window.after('maps-changed', { startupChanged: true })).toStrictEqual([
        'library_view.objectsView.refreshMarks',
        'scene_editor_view.refreshRounds',
        ...SOMETHING_CHANGED,
      ])
    })

    await it('keeps a map that was changed while it is closed', async () => {
      expect(window.after('closed-map-edited', { mapId: 'cave' })).toStrictEqual([
        'mapPersistCtl.markEdited',
        ...SOMETHING_CHANGED,
        'mapLists.mapEdited',
      ])
      expect(window.after('map-editor-data-changed', { mapId: 'cave' })).toStrictEqual([
        'mapPersistCtl.persistMap',
        'scenes.refreshAtlasPosition',
      ])
      window.close()
    })
  })
}
