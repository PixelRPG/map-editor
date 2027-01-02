/** The ways into the Library, what its actions do, and the sheets of the open map. Needs GTK and a display. */

import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('the Library in the window', async () => {
    const display = isGjs ? await import('./display.probe.ts') : null
    const probe = display?.hasDisplay() ? await import('./library-verbs.probe.ts') : null
    if (!probe) {
      await it.skip('needs GJS + a display: the Library in the window')
      return
    }
    const { openLibrary, copyOf, moreTiles, newGame, packs, wordsOf } = probe

    await it('goes to the characters for what is done with one', async () => {
      const at = await openLibrary()
      const on = (asked: unknown[]) => ({
        asked: [['people.refresh'], ['objects.refresh'], asked],
        page: 'characters',
        said: 0,
      })
      expect(at.act('open-character', 'granny')).toStrictEqual(on(['cast.focusCharacter', 'granny']))
      expect(at.act('edit-appearance', 'hero')).toStrictEqual(on(['cast.focusCharacterBySheet', 'hero']))
      expect(at.act('new-animation', 'hero')).toStrictEqual(on(['cast.presentNewAnimationForSheet', 'hero']))
      expect(at.act('show-animation-menu', 'walk')).toStrictEqual(on(['cast.popupAnimationMenu', 'walk']))
      expect(at.act('delete-character', 'granny')).toStrictEqual(on(['cast.deleteCharacter', 'granny']))
      at.close()
    })

    await it('goes to the things and to the graphics likewise', async () => {
      const at = await openLibrary()
      const on = (page: string, asked: unknown[]) => ({
        asked: [['people.refresh'], ['objects.refresh'], asked],
        page,
        said: 0,
      })
      expect(at.act('open-object', 'chest')).toStrictEqual(on('things', ['things.focusObject', 'chest']))
      expect(at.act('delete-thing', 'chest')).toStrictEqual(on('things', ['things.deleteThing', 'chest']))
      expect(at.act('new-object', 'sign')).toStrictEqual(on('things', ['objects.createFromTemplate', 'sign']))
      expect(at.act('open-tileset', 'garden')).toStrictEqual(on('graphics', ['tiles.focusTileset', 'garden']))
      expect(at.act('open-appearance', 'hero')).toStrictEqual(on('graphics', ['tiles.focusAppearance', 'hero']))
      expect(at.act('new-spriteset')).toStrictEqual(on('graphics', ['tiles.presentAppearanceImportDialog']))
      at.close()
    })

    await it('stays where one is for a dialog, and for what goes to the map', async () => {
      const at = await openLibrary()
      const here = (...asked: unknown[]) => ({ asked: [asked], page: 'world', said: 0 })
      expect(at.act('new-character')).toStrictEqual(here('cast.presentNewCharacterDialog'))
      expect(at.act('add-graphics')).toStrictEqual(here('tiles.presentAddGraphicsDialog'))
      expect(at.act('edit-terrains', 'new')).toStrictEqual(here('tiles.editTerrains', 'new'))
      expect(at.act('toggle-object-cast', 'chest')).toStrictEqual(here('objects.toggleCastMember', 'chest'))
      expect(at.act('place-character', 'granny')).toStrictEqual(here('hand.placeThing', 'granny'))
      expect(at.act('place-thing', 'chest')).toStrictEqual(here('hand.placeThing', 'chest'))
      expect(at.act('draw-tiles')).toStrictEqual(here('pictures.draw'))
      expect(at.act('pull-larger')).toStrictEqual(here('pictures.pullLarger'))
      expect(at.act('add-tileset', 'garden')).toStrictEqual(here('pictures.paintWith', 'garden'))
      at.close()
    })

    await it('puts a new sheet of tiles on the open map, elsewhere only into the game', async () => {
      const at = await openLibrary()
      expect(at.act('new-tileset').asked).toStrictEqual([['tiles.presentTilesetImportDialog']])
      at.standOnMap()
      expect(at.there(() => at.window.activateAction('win', 'new-tileset')).asked).toStrictEqual([['pictures.import']])
      at.close()
    })

    await it('says that a game has to be open first', async () => {
      const at = await openLibrary({ game: null })
      for (const name of ['new-character', 'new-tileset', 'new-thing'])
        expect(at.there(() => at.window.activateAction('win', name))).toStrictEqual({
          asked: [],
          page: 'world',
          said: 1,
        })
      at.close()
    })

    await it('shows a new thing in the Library, unless it goes onto the open map', async () => {
      for (const isOnMap of [false, true]) {
        const at = await openLibrary({ map: 'blank-scene' })
        let made = () => {}
        at.note('things', at.parts._library_view.objectsView, {
          presentNewThing: (_only: unknown, beforeCreate: () => void) => {
            made = beforeCreate
          },
        })
        const asks = () => at.window.activateAction('win', 'new-thing')
        if (isOnMap) at.standOnMap()
        const asked = at.there(asks)
        // The lists are filled before the dialog asks what is in them.
        expect(asked.asked).toStrictEqual([['people.refresh'], ['objects.refresh'], ['things.presentNewThing']])
        expect(asked.page).toBe(isOnMap ? 'map' : 'world')
        const chip = at.chip()
        at.there(made)
        expect(at.chip()).toBe(isOnMap ? chip : 'things')
        at.close()
      }
    })

    await it('fills the lists on the way into the Library, and not on the way to another page', async () => {
      const at = await openLibrary()
      const go = (page: string) => at.there(() => at.window.activateAction('win', 'mode', page))
      expect(go('library').asked).toStrictEqual([['people.refresh'], ['objects.refresh']])
      expect(go('world').asked).toStrictEqual([])
      at.close()
    })

    await it('turns Full view on for a link to the graphics, and not for the other pages', async () => {
      const at = await openLibrary({ isFullView: false })
      expect(at.act('library-chip', 'things').said).toBe(0)
      expect([at.chip(), at.isFullView()]).toStrictEqual(['things', false])
      expect(at.act('open-tileset', 'garden')).toStrictEqual({
        asked: [['people.refresh'], ['objects.refresh'], ['tiles.focusTileset', 'garden']],
        page: 'graphics',
        said: 1,
      })
      expect(at.isFullView()).toBe(true)
      at.close()
    })

    await it('opens on the page somebody picked last in this game, and remembers only what was picked', async () => {
      const game = newGame()
      const first = await openLibrary({ game })
      first.page('library')
      // Nobody picked that one.
      expect([first.chip(), first.remembered()]).toStrictEqual(['characters', null])
      first.pick('things')
      expect(first.remembered()).toBe('things')
      first.close()
      const at = await openLibrary({ game })
      expect(at.chip()).toBe('things')
      at.page('library')
      expect(at.chip()).toBe('things')
      at.pick('graphics')
      at.page('world')
      at.page('library')
      expect([at.chip(), at.remembered()]).toStrictEqual(['graphics', 'graphics'])
      at.close()
    })

    await it('opens where the people of the game are when nobody picked a page yet', async () => {
      const at = await openLibrary()
      // Beside the hero, who is a character and does not count.
      const hero = at.library().filter(({ id }) => id === 'hero')
      at.setLibrary([...hero, { id: 'oma', name: 'Oma', components: [], editorData: { template: 'npc' } }])
      at.page('library')
      expect([at.chip(), at.remembered()]).toStrictEqual(['things', null])
      at.close()
    })

    await it('copies a character under the name somebody gives it, and takes the copy back', async () => {
      const at = await openLibrary()
      const copy = await copyOf(at, 'copy-character', 'granny', 'Aunt $& May')
      const original = at.library().find(({ id }) => id === 'granny')
      expect(copy?.question.heading).toBe('Copy character')
      expect(copy?.question.button).toBe('Copy')
      expect(copy?.question.offered).toBe(`Copy of ${original?.name}`)
      expect(copy?.made.map(({ name }) => name)).toStrictEqual(['Aunt $& May'])
      // The list knows it only after it was filled anew.
      expect(copy?.asked.filter(([name]) => name !== 'objects.refresh').slice(-2)).toStrictEqual([
        ['people.refresh'],
        ['cast.focusCharacter', copy?.made[0].id],
      ])
      expect(copy?.said).toBe(`Copied “${original?.name}”`)
      expect(copy?.afterUndo).toBe(0)
      at.close()
    })

    await it('copies a thing likewise, and nothing when the question is called off', async () => {
      const at = await openLibrary()
      const thing = 'sign'
      const copy = await copyOf(at, 'copy-thing', thing, 'Second sign')
      expect(copy?.question.heading).toBe('Copy thing')
      expect(JSON.stringify(copy?.asked)).toContain(JSON.stringify(['things.focusObject', copy?.made[0].id]))
      expect(copy?.asked.some(([name]) => name === 'cast.focusCharacter')).toBe(false)
      const none = await copyOf(at, 'copy-thing', thing, null)
      expect([none?.made, none?.said]).toStrictEqual([[], null])
      expect(await copyOf(at, 'copy-thing', 'nowhere', 'X')).toBe(null)
      at.close()
    })

    await it('copies and names the one that is open when no other is meant', async () => {
      const at = await openLibrary()
      const open = at.parts._library_view.objectsView.activeItemId
      const copy = await copyOf(at, 'copy-thing', '', 'Another')
      expect(copy?.question.offered).toBe(`Copy of ${at.library().find(({ id }) => id === open)?.name}`)
      const person = at.parts._library_view.castView.activeItemId
      const second = await copyOf(at, 'copy-character', '', 'Another')
      expect(second?.question.offered).toBe(`Copy of ${at.library().find(({ id }) => id === person)?.name}`)
      at.close()
    })

    await it('paints from another sheet of the open map, and from none without a map', async () => {
      const at = await openLibrary({ map: 'blank-scene' })
      const pick = () => at.there(() => at.window.activateAction('win', 'select-tileset', 'garden')).asked
      const sheets = at.project?.resource.maps.get('blank-scene')?.mapData?.spriteSets
      expect(sheets?.length).toBeGreaterThan(0)
      expect(pick()).toStrictEqual([['map.loadTileset', at.project, 'garden', sheets]])
      at.scene.id = null
      expect(pick()).toStrictEqual([])
      at.close()
    })

    await it('offers what the open map could be painted with, and does what one picks', async () => {
      const at = await openLibrary({ map: 'blank-scene' })
      const { dialog, did, listed } = await moreTiles(at, 'off')
      expect(listed).toStrictEqual(['The $& village', 'Garden'])
      const picks = (go: () => void) => at.there(go).asked
      expect(picks(() => dialog.emit('sheet-selected', 'plum'))).toStrictEqual([['pictures.paintWith', 'plum']])
      expect(picks(() => dialog.emit('tiles-shown', 'garden')).at(-1)).toStrictEqual(['map.showTilesOf', 'garden'])
      expect(picks(() => dialog.emit('import-requested'))).toStrictEqual([['pictures.import']])
      expect(picks(() => dialog.emit('draw-requested'))).toStrictEqual([['pictures.draw']])
      const { tiles } = packs()
      at.note('game', at.parts._projectStore.comingSheets, { addPack: null })
      expect(picks(() => dialog.emit('pack-selected', tiles))[0]).toStrictEqual(['map.setStarterPackBusy', tiles])
      const before = new Set(at.toasts())
      dialog.emit('sheet-taken-off', 'village')
      const said = at.toasts().find((toast) => !before.has(toast))
      expect(wordsOf(said)).toBe('“The $& village” is off this map')
      expect(did).toStrictEqual(['closed'])
      at.close()
    })

    await it('has all that somebody drew as one: taken off together, and shown where some of it lies', async () => {
      const map = 'blank-scene'
      const at = await openLibrary({ map })
      const sheets = [
        { id: 'garden', name: 'Garden', tiles: 2 },
        { id: 'own-pieces', name: 'Tree', tiles: 4 },
        { id: 'own-drawings', name: 'My things', tiles: 0 },
      ]
      const { dialog, did, listed } = await moreTiles(at, 'off', sheets)
      expect(listed).toStrictEqual(['My things', 'Garden'])
      const shown = at.there(() => dialog.emit('tiles-shown', 'own-drawings')).asked
      expect(shown.at(-1)).toStrictEqual(['map.showTilesOf', 'own-pieces'])
      const before = new Set(at.toasts())
      const asked = at.there(() => dialog.emit('sheet-taken-off', 'own-drawings')).asked
      expect(asked.filter(([what]) => what === 'sheets.takeOff')).toStrictEqual([
        ['sheets.takeOff', map, 'own-drawings', 'own-pieces'],
      ])
      expect(wordsOf(at.toasts().find((toast) => !before.has(toast)))).toBe('“My things” is off this map')
      expect(did).toStrictEqual(['closed'])
      at.close()
    })

    await it('keeps a sheet that was painted with on the map, and takes one for gone that is', async () => {
      for (const [how, did] of [
        ['painted', 'kept garden of 2'],
        ['gone', 'closed'],
      ] as const) {
        const map = 'blank-scene'
        const at = await openLibrary({ map })
        const more = await moreTiles(at, how)
        const seen = at.there(() => more.dialog.emit('sheet-taken-off', 'garden'))
        expect(more.did).toStrictEqual([did])
        expect(seen.said).toBe(0)
        expect(JSON.stringify(seen.asked)).toContain(JSON.stringify(['sheets.takeOff', map, 'garden']))
        expect(JSON.stringify(seen.asked)).toContain(JSON.stringify(['sheets.has', map, 'garden']))
        at.close()
      }
    })

    await it('adds a pack to the open map and paints with it', async () => {
      const at = await openLibrary({ map: 'blank-scene' })
      const { tiles } = packs()
      at.note('game', at.parts._projectStore.comingSheets, { addPack: async () => ({ spriteSetId: 'new' }) })
      at.asked.length = 0
      at.window.activateAction('win', 'add-starter-pack', tiles)
      await ended(at.asked, 'map.setStarterPackBusy')
      const [busy, added, shown, done] = at.asked
      expect(busy).toStrictEqual(['map.setStarterPackBusy', tiles])
      expect([added[0], (added[1] as { id: string }).id, added[3]]).toStrictEqual([
        'game.addPack',
        tiles,
        'blank-scene',
      ])
      expect(String(added[2])).toContain('.json')
      expect(shown).toStrictEqual(['map.showAddedTileset', at.project, 'blank-scene', 'new'])
      expect(done).toStrictEqual(['map.setStarterPackBusy', null])
      at.close()
    })

    await it('adds a pack to the game alone when no map is open, or when it has figures', async () => {
      const { tiles, figure } = packs()
      for (const [pack, map, lands] of [
        [tiles, null, 'tiles.focusTileset'],
        [figure, 'blank-scene', 'tiles.focusAppearance'],
      ] as const) {
        const at = await openLibrary({ map })
        at.note('game', at.parts._projectStore.comingSheets, { addPack: async () => ({ spriteSetId: 'new' }) })
        at.asked.length = 0
        at.window.activateAction('win', 'add-starter-pack', pack)
        await ended(at.asked, 'tiles.setStarterPackBusy')
        const [busy, added, shown, done] = at.asked
        expect(busy).toStrictEqual(['tiles.setStarterPackBusy', pack])
        expect([added[0], added[3]]).toStrictEqual(['game.addPack', null])
        expect(shown).toStrictEqual([lands, 'new'])
        expect(done).toStrictEqual(['tiles.setStarterPackBusy', null])
        at.close()
      }
    })

    await it('waits for a pack no longer when it did not come, and knows no other pack', async () => {
      for (const map of [null, 'blank-scene']) {
        const at = await openLibrary({ map })
        const { tiles } = packs()
        at.note('game', at.parts._projectStore.comingSheets, { addPack: async () => null })
        at.asked.length = 0
        at.window.activateAction('win', 'add-starter-pack', tiles)
        const page = map ? 'map' : 'tiles'
        await ended(at.asked, `${page}.setStarterPackBusy`)
        expect(at.asked.map(([name]) => name)).toStrictEqual([
          `${page}.setStarterPackBusy`,
          'game.addPack',
          `${page}.setStarterPackBusy`,
        ])
        expect(at.there(() => at.window.activateAction('win', 'add-starter-pack', 'nowhere')).asked).toStrictEqual([])
        at.close()
      }
    })
  })
}

/** Until the spinner is told to go. */
async function ended(asked: unknown[][], name: string): Promise<void> {
  for (let i = 0; i < 20 && !asked.some(([who, what]) => who === name && what === null); i++) await Promise.resolve()
}
